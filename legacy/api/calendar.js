// Operations Ledger — Google Calendar (shared team calendar via service account).
// POST /api/calendar { events:[{ summary, description, start, end, allDay, date }] }
//   time event: { summary, description, start:"YYYY-MM-DDTHH:mm", end? }
//   all-day:    { summary, description, allDay:true, date:"YYYY-MM-DD" }
//   → { ok:true, created:N, results:[{id, htmlLink}] }
//
// Auth: service-account JWT (RS256) → OAuth token → Calendar API. All server-side.
// Env: GOOGLE_SERVICE_ACCOUNT (full JSON), GOOGLE_CALENDAR_ID (calendar shared with
//      the service-account email, "Make changes to events"). TZ fixed to Asia/Kolkata.

import crypto from 'crypto';
import { requireGate } from './_google.js';

export const config = { maxDuration: 15 };

const TZ = 'Asia/Kolkata';
const b64url = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function getToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar',
    aud: tokenUri, iat: now, exp: now + 3600,
  }));
  const signing = `${header}.${claim}`;
  const sig = b64url(crypto.sign('RSA-SHA256', Buffer.from(signing), sa.private_key));
  const r = await fetch(tokenUri, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${signing}.${sig}` }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('auth failed: ' + (d.error_description || d.error || r.status));
  return d.access_token;
}

function toRFC(local) {
  let s = String(local || '');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) s += ':00';
  return s;
}
function addHour(local) {
  const d = new Date(toRFC(local) + 'Z'); // treat wall-clock as UTC to add an hour safely (India has no DST)
  if (isNaN(d.getTime())) return toRFC(local);
  d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString().slice(0, 19);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  const calId = process.env.GOOGLE_CALENDAR_ID;
  if (!raw) return res.status(500).json({ error: 'Google Calendar isn’t set up yet (service account missing).' });
  if (!calId) return res.status(500).json({ error: 'Google Calendar isn’t set up yet — share a calendar with the service account and set its ID.' });
  let sa; try { sa = JSON.parse(raw); } catch { return res.status(500).json({ error: 'Service-account config is invalid.' }); }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
  const events = Array.isArray(body && body.events) ? body.events : (body && body.event ? [body.event] : null);
  if (!events || !events.length) return res.status(400).json({ error: 'Expected { events: [...] }.' });
  if (events.length > 50) return res.status(413).json({ error: 'Too many events (max 50).' });

  try {
    const token = await getToken(sa);
    const results = [];
    for (const ev of events) {
      const summary = String(ev.summary || 'Untitled').slice(0, 300);
      const description = String(ev.description || '').slice(0, 2000);
      let start, end;
      if (ev.allDay && ev.date) {
        const nd = new Date(ev.date + 'T00:00:00'); nd.setDate(nd.getDate() + 1);
        start = { date: ev.date };
        end = { date: nd.toISOString().slice(0, 10) };
      } else if (ev.start) {
        start = { dateTime: toRFC(ev.start), timeZone: TZ };
        end = { dateTime: ev.end ? toRFC(ev.end) : addHour(ev.start), timeZone: TZ };
      } else {
        continue;
      }
      const eventBody = {
        summary, description, start, end,
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] },
      };
      if (ev.location) eventBody.location = String(ev.location).slice(0, 300);
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(eventBody),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((d.error && d.error.message) || ('Calendar API ' + r.status));
      results.push({ id: d.id, htmlLink: d.htmlLink });
    }
    return res.status(200).json({ ok: true, created: results.length, results });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
