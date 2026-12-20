import { NextResponse } from "next/server";
import crypto from "crypto";

export const maxDuration = 15;

// Shared team calendar via a Google service account (JWT → OAuth token → Calendar API).
// Env: GOOGLE_SERVICE_ACCOUNT (full JSON), GOOGLE_CALENDAR_ID. TZ = Asia/Kolkata.
const TZ = "Asia/Kolkata";
const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

interface SA { client_email: string; private_key: string; token_uri?: string }

async function getToken(sa: SA): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar",
    aud: tokenUri, iat: now, exp: now + 3600,
  }));
  const signing = `${header}.${claim}`;
  const sig = b64url(crypto.sign("RSA-SHA256", Buffer.from(signing), sa.private_key));
  const r = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${signing}.${sig}` }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("auth failed: " + (d.error_description || d.error || r.status));
  return d.access_token;
}

const toRFC = (local: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? local + ":00" : local;
function addHour(local: string): string {
  const d = new Date(toRFC(local) + "Z");
  if (isNaN(d.getTime())) return toRFC(local);
  d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString().slice(0, 19);
}

interface Ev { summary?: string; description?: string; start?: string; end?: string; allDay?: boolean; date?: string; location?: string }

export async function POST(req: Request) {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  const calId = process.env.GOOGLE_CALENDAR_ID;
  if (!raw) return NextResponse.json({ error: "Google Calendar isn’t set up yet (service account missing)." }, { status: 500 });
  if (!calId) return NextResponse.json({ error: "Google Calendar isn’t set up — share a calendar with the service account and set its ID." }, { status: 500 });
  let sa: SA;
  try {
    sa = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Service-account config is invalid." }, { status: 500 });
  }

  let body: { events?: Ev[]; event?: Ev };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const events = Array.isArray(body.events) ? body.events : body.event ? [body.event] : null;
  if (!events || !events.length) return NextResponse.json({ error: "Expected { events: [...] }." }, { status: 400 });
  if (events.length > 50) return NextResponse.json({ error: "Too many events (max 50)." }, { status: 413 });

  try {
    const token = await getToken(sa);
    const results: { id: string; htmlLink: string }[] = [];
    for (const ev of events) {
      const summary = String(ev.summary || "Untitled").slice(0, 300);
      const description = String(ev.description || "").slice(0, 2000);
      let start: Record<string, string>, end: Record<string, string>;
      if (ev.allDay && ev.date) {
        const nd = new Date(ev.date + "T00:00:00");
        nd.setDate(nd.getDate() + 1);
        start = { date: ev.date };
        end = { date: nd.toISOString().slice(0, 10) };
      } else if (ev.start) {
        start = { dateTime: toRFC(ev.start), timeZone: TZ };
        end = { dateTime: ev.end ? toRFC(ev.end) : addHour(ev.start), timeZone: TZ };
      } else {
        continue;
      }
      const eventBody: Record<string, unknown> = {
        summary, description, start, end,
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
      };
      if (ev.location) eventBody.location = String(ev.location).slice(0, 300);
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(eventBody),
      });
      const dd = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((dd.error && dd.error.message) || "Calendar API " + r.status);
      results.push({ id: dd.id, htmlLink: dd.htmlLink });
    }
    return NextResponse.json({ ok: true, created: results.length, results });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
