// Operations Ledger — Google Calendar (shared team calendar via service account).
// POST /api/calendar { events:[{ summary, description, start, end, allDay, date }] }
//   time event: { summary, description, start:"YYYY-MM-DDTHH:mm", end? }
//   all-day:    { summary, description, allDay:true, date:"YYYY-MM-DD" }
//   → { ok:true, created:N, results:[{id, htmlLink}] }
//
// An event may carry `people: [names]`: it is added to each of those people's own calendar (the
// "Calendar ID" set for them in Team & Roles) and, when GOOGLE_CALENDAR_ID is set, to the shared team calendar too.
// GET /api/calendar                → setup status (service-account email is shown to admins)
// GET /api/calendar?test=<calId>   → admins: can the service account reach that calendar?
//
// Auth: service-account JWT (RS256) → OAuth token → Calendar API. All server-side.
// Env: GOOGLE_SERVICE_ACCOUNT (full JSON), GOOGLE_CALENDAR_ID (optional shared calendar). Every calendar,
//      shared or personal, must be shared with the service-account email ("Make changes to events").
//      TZ fixed to Asia/Kolkata.

import crypto from 'crypto';
import { requireGate, loadAccess } from '../gate.js';
import { roleRank } from '../access.js';
import { connectedEmails, googleAccessToken } from '../connectors.js';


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

const lc = s => String(s || '').trim().toLowerCase();

// Where should this event go? People who connected their Google account (Connectors) get it on their own primary
// calendar; otherwise a Calendar ID set for them in Team & Roles (shared with the service account); plus the shared team calendar.
export function resolveTargets(ev, users, defaultId, connected = new Set()) {
  const out = { users: [], calendars: [] };
  const add = (list, v) => { if (v && !list.includes(v)) list.push(v); };
  for (const n of Array.isArray(ev.people) ? ev.people : []) {
    const u = (users || []).find(x => x.active !== false && (lc(x.name) === lc(n) || lc(x.email) === lc(n)));
    if (!u) continue;
    if (connected.has(u.email)) add(out.users, u.email);
    else if (u.calendarId) add(out.calendars, u.calendarId);
  }
  add(out.calendars, defaultId);
  return out;
}

function eventTimes(ev) {
  if (ev.allDay && ev.date) {
    const nd = new Date(ev.date + 'T00:00:00Z'); nd.setUTCDate(nd.getUTCDate() + 1);   // UTC math so the server's timezone can't shift the day
    return { start: { date: ev.date }, end: { date: nd.toISOString().slice(0, 10) } };
  }
  if (ev.start) return { start: { dateTime: toRFC(ev.start), timeZone: TZ }, end: { dateTime: ev.end ? toRFC(ev.end) : addHour(ev.start), timeZone: TZ } };
  return null;
}

const readSA = () => { try { return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT || ''); } catch { return null; } };

// Adds events to everyone's calendars (see resolveTargets). Returns { results, failed, noTarget, unreached } where
// `unreached` lists the people named on events who had no calendar to add to.
export async function addEvents(events, users, { defaultId = '', sa = null, raw = '' } = {}) {
  const connected = await connectedEmails();
  let saToken = null;
  const serviceToken = async () => { if (saToken) return saToken; if (!sa) throw new Error(raw ? 'Service-account config is invalid.' : 'Google Calendar isn’t set up yet (service account missing).'); return (saToken = await getToken(sa)); };
  const results = []; const failed = []; const unreached = []; let noTarget = 0;
  for (const ev of events) {
    const times = eventTimes(ev);
    if (!times) continue;
    const targets = resolveTargets(ev, users, defaultId, connected);
    if (!targets.users.length && !targets.calendars.length) { noTarget++; for (const n of Array.isArray(ev.people) ? ev.people : []) if (!unreached.includes(n)) unreached.push(n); continue; }
    const eventBody = {
      summary: String(ev.summary || 'Untitled').slice(0, 300), description: String(ev.description || '').slice(0, 2000), ...times,
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] },
    };
    if (ev.location) eventBody.location = String(ev.location).slice(0, 300);
    const who = Array.isArray(ev.people) ? ev.people.join(', ') : '';
    const insert = async (label, calId, token) => {
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(eventBody),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) failed.push({ calendar: label, people: who, error: (d.error && d.error.message) || ('Calendar API ' + r.status) });
      else results.push({ calendar: label, people: who, id: d.id, htmlLink: d.htmlLink });
    };
    for (const email of targets.users) {
      try { await insert(email + ' (connected)', 'primary', await googleAccessToken(email)); } catch (e) { failed.push({ calendar: email, people: who, error: e.message }); }
    }
    for (const calId of targets.calendars) {
      try { await insert(calId, calId, await serviceToken()); } catch (e) { failed.push({ calendar: calId, people: who, error: e.message }); }
    }
  }
  return { results, failed, noTarget, unreached };
}

export const readServiceAccount = readSA;

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  const defaultId = process.env.GOOGLE_CALENDAR_ID || '';
  const sa = raw ? readSA() : null;

  if (req.method === 'GET') {
    const admin = !!(req.user && req.user.perms && req.user.perms.users);
    const q = req.query || {};
    if (q.test) {
      if (!admin) return res.status(403).json({ error: 'Only users with the “manage users” right can test calendars.' });
      if (!sa) return res.status(500).json({ error: 'Google Calendar isn’t set up yet (service account missing).' });
      try {
        const token = await getToken(sa);
        const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(String(q.test))}/events?maxResults=1`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return res.status(200).json({ ok: false, error: r.status === 404 ? 'Not found — check the ID, and share that calendar with the service account.' : ((d.error && d.error.message) || ('Calendar API ' + r.status)) });
        return res.status(200).json({ ok: true, calendar: d.summary || String(q.test) });
      } catch (e) { return res.status(200).json({ ok: false, error: e.message }); }
    }
    return res.status(200).json({ configured: !!sa, sharedCalendar: !!defaultId, serviceAccountEmail: admin && sa ? sa.client_email : undefined });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
  const events = Array.isArray(body && body.events) ? body.events : (body && body.event ? [body.event] : null);
  if (!events || !events.length) return res.status(400).json({ error: 'Expected { events: [...] }.' });
  if (events.length > 50) return res.status(413).json({ error: 'Too many events (max 50).' });

  try {
    // Two kinds of "Add to calendar":
    //   scope "me" (default) — only the calendar of whoever pressed the button; never anyone else's, never the shared team calendar.
    //   scope "all"          — the sender + the event's people (only those at the sender's level or below, as with assigning work)
    //                          + the shared team calendar, if one is set.
    // (Assigning work to someone is a separate, automatic path: assignCalendar.js.)
    const access = await loadAccess();
    const wholeTeam = body && body.scope === 'all';
    const myRank = roleRank(req.user.role);
    const mine = events.map(ev => {
      let people = [req.user.email];
      if (wholeTeam) for (const n of Array.isArray(ev.people) ? ev.people : []) {
        const u = (access.users || []).find(x => x.active !== false && (lc(x.name) === lc(n) || lc(x.email) === lc(n)));
        if (u && roleRank(u.role) <= myRank && !people.includes(u.email)) people.push(u.email);
      }
      return { ...ev, people };
    });
    const { results, failed, noTarget } = await addEvents(mine, access.users, { defaultId: wholeTeam ? defaultId : '', sa, raw });
    if (!results.length && noTarget && !failed.length) return res.status(400).json({ error: 'Connect your own Google Calendar first — Connectors → Connect Google Calendar (or ask an admin to put your Calendar ID in Team & Roles).' });
    if (!results.length && failed.length) return res.status(502).json({ error: failed[0].error + (failed[0].calendar ? ' (' + failed[0].calendar + ' — is it shared with the service account?)' : ''), failed });
    return res.status(200).json({ ok: true, created: results.length, results, failed, skipped: noTarget });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
