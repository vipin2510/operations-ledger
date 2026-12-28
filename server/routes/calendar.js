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
import { readRow, writeRow, withLock } from '../store.js';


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

// The people named on an event who have nowhere to put it (not connected, no Calendar ID, or not a user at all) — shown as ONE warning,
// while everybody else on the same task still gets their event. Names are shown as people know them (a user's name, not their email).
export function unreachedPeople(ev, users, connected = new Set()) {
  const out = [];
  for (const n of Array.isArray(ev.people) ? ev.people : []) {
    const u = (users || []).find(x => x.active !== false && (lc(x.name) === lc(n) || lc(x.email) === lc(n)));
    if (u && (connected.has(u.email) || u.calendarId)) continue;
    const shown = u ? u.name : String(n);
    if (shown && !out.includes(shown)) out.push(shown);
  }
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
    for (const n of unreachedPeople(ev, users, connected)) if (!unreached.includes(n)) unreached.push(n);
    if (!targets.users.length && !targets.calendars.length) { noTarget++; continue; }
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

// ── Clear the caller's own Google Calendar for a date range ──────────────────────────────────────────────────────
// Deletes EVERYTHING on their primary calendar between two dates (not only what this app added) — so it is guarded:
// only their own connected calendar, a required range of at most a year, a preview first, and the delete must name the
// exact count it previewed (if the calendar changed in between, nothing is deleted).
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_CAP = 20000;                                               // most events looked at in one request (safety)
const WORKERS = 3;

// Every clear round is written to a durable audit log (who, whose calendar, which dates, how many gone/failed/left, and the title + start of
// each deleted event) so an admin can later ask "what was deleted, how much is left". A logging problem never stops the deleting.
const LOG_ID = 'calendar_clear_log';
const LOG_KEEP = 400;
async function auditClear(entry) {
  try {
    await withLock(LOG_ID, async () => {
      const row = (await readRow(LOG_ID, null)) || {};
      const runs = Array.isArray(row.runs) ? row.runs : [];
      runs.push(entry);
      await writeRow(LOG_ID, { runs: runs.slice(-LOG_KEEP) });
    });
  } catch (e) { console.log('[calendar] could not write the clear log: ' + e.message); }
}
const budgetMs = () => Number(process.env.CLEAR_BUDGET_MS ?? 20000);   // a round must end well inside the proxy's 60 s even when Google is slow: the client simply asks again
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayAfter = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

export async function clearCalendar(req, res, body) {
  const from = String(body.from || ''), to = String(body.to || '');
  const ok = d => DATE_RE.test(d) && !isNaN(new Date(d + 'T00:00:00Z').getTime()) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  if (!ok(from) || !ok(to)) return res.status(400).json({ error: 'Choose a valid From and To date.' });
  if (from > to) return res.status(400).json({ error: '“From” must not be after “To”.' });
  if ((new Date(to + 'T00:00:00Z') - new Date(from + 'T00:00:00Z')) / 864e5 > 3660) return res.status(400).json({ error: 'That range is too long (more than 10 years).' });
  // Admins (manage-users right, real admin not "view as") may clear someone else's calendar; everyone else only their own.
  let who = req.user.email;
  const target = String(body.target || '').trim().toLowerCase();
  if (target && target !== String(req.user.email).toLowerCase()) {
    if (!(req.user.perms && req.user.perms.users) || req.user.viewAs) return res.status(403).json({ error: 'Only an admin can clear someone else’s calendar.' });
    const access = await loadAccess();
    const person = (access.users || []).find(u => String(u.email).toLowerCase() === target && u.active !== false);
    if (!person) return res.status(400).json({ error: 'That person is not on the team.' });
    who = person.email;
  }
  let token;
  try { token = await googleAccessToken(who); } catch (e) { return res.status(400).json({ error: /not connected/.test(e.message) ? (who === req.user.email ? 'Connect your Google Calendar first (Connectors).' : 'That person has not connected their Google Calendar, so there is nothing to clear.') : e.message }); }

  const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const auth = { Authorization: 'Bearer ' + token };
  const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'false', maxResults: '250', timeMin: from + 'T00:00:00+05:30', timeMax: dayAfter(to) + 'T00:00:00+05:30' });
  const events = [];
  let page = '';
  do {
    if (page) q.set('pageToken', page); else q.delete('pageToken');
    const r = await fetch(base + '?' + q.toString(), { headers: auth });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: (d.error && d.error.message) || ('Calendar API ' + r.status) });
    // Google's own "birthday" events cannot be deleted (the API refuses every time) — leaving them in would make the count never reach 0.
    for (const it of d.items || []) if (it.id && it.status !== 'cancelled' && it.eventType !== 'birthday') events.push({ id: it.id, summary: it.summary || '(no title)', start: (it.start && (it.start.dateTime || it.start.date)) || '' });
    page = d.nextPageToken || '';
  } while (page && events.length < LIST_CAP);

  if (!body.confirm) {
    return res.status(200).json({ ok: true, preview: true, count: events.length, capped: events.length >= LIST_CAP, sample: events.slice(0, 8).map(e => ({ summary: e.summary, start: e.start })) });
  }
  // The first confirm must match the preview exactly; follow-up rounds (resume) just carry on with whatever is left.
  if (!body.resume && Number(body.expect) !== events.length) return res.status(409).json({ error: 'Your calendar changed since the preview (' + events.length + ' events now). Preview again before deleting.', count: events.length });

  // Large ranges are done in rounds: delete for up to ~40 s, then say how many are left; the client asks again (resume) until none are.
  let deleted = 0; const failed = [];
  const started = Date.now();
  const deadline = started + budgetMs();
  const kill = async e => {
    for (let tryNo = 0; tryNo < 4; tryNo++) {
      const r = await fetch(base + '/' + encodeURIComponent(e.id) + '?sendUpdates=none', { method: 'DELETE', headers: auth, signal: AbortSignal.timeout(12000) });
      if (r.ok || r.status === 404 || r.status === 410) return null;
      const d = await r.json().catch(() => ({}));
      const msg = (d.error && d.error.message) || ('Calendar API ' + r.status);
      const slow = r.status === 429 || (r.status === 403 && /rate|quota/i.test(msg));
      if (!slow || tryNo === 3) return msg;
      await sleep(500 * 2 ** tryNo);                                   // Google asked us to slow down: back off and retry
    }
  };
  // Google deletes are slow (about 1–1.5 s each) and it throttles hard when hit in parallel, so: 3 workers, each stops taking new
  // events once the time is up (but always does at least one, so every round makes progress).
  const queue = events.slice();
  const gone = [];
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    for (let n = 0; queue.length && (n === 0 || Date.now() < deadline); n++) {
      const e = queue.shift();
      try { const err = await kill(e); if (err) failed.push(err); else { deleted++; gone.push({ summary: e.summary, start: e.start }); } } catch (err) { failed.push(err.message); }
    }
  }));
  const remaining = queue.length;
  await auditClear({ at: new Date().toISOString(), by: req.user.email, calendar: who, from, to, deleted, failed: failed.length, left: remaining, firstError: failed[0] || '', ms: Date.now() - started, items: gone });
  console.log('[calendar] ' + req.user.email + ' cleared ' + deleted + ' event(s) of ' + who + ' between ' + from + ' and ' + to + ' — failed ' + failed.length + ', left ' + remaining + ', ' + (Date.now() - started) + ' ms' + (failed[0] ? ', first error: ' + failed[0] : ''));
  return res.status(200).json({ ok: true, deleted, failed: failed.length, remaining, more: remaining > 0 || events.length >= LIST_CAP, error: failed[0] || undefined });
}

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
    if (q.clearlog) {
      if (!admin) return res.status(403).json({ error: 'Only an admin can see the clear log.' });
      const runs = ((await readRow(LOG_ID, null)) || {}).runs || [];
      const want = String(q.clearlog).toLowerCase();
      const mine = want === '1' ? runs : runs.filter(x => String(x.calendar).toLowerCase() === want);
      const total = mine.reduce((a, x) => ({ deleted: a.deleted + x.deleted, failed: a.failed + x.failed }), { deleted: 0, failed: 0 });
      return res.status(200).json({ rounds: mine.length, ...total, lastLeft: mine.length ? mine[mine.length - 1].left : null, runs: mine.slice(-100) });
    }
    return res.status(200).json({ configured: !!sa, sharedCalendar: !!defaultId, serviceAccountEmail: admin && sa ? sa.client_email : undefined });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
  if (body && body.action === 'clear') { try { return await clearCalendar(req, res, body); } catch (e) { return res.status(502).json({ error: e.message }); } }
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
    const { results, failed, noTarget, unreached } = await addEvents(mine, access.users, { defaultId: wholeTeam ? defaultId : '', sa, raw });
    if (!results.length && noTarget && !failed.length) return res.status(400).json({ error: 'Connect your own Google Calendar first — Connectors → Connect Google Calendar (or ask an admin to put your Calendar ID in Team & Roles).' });
    if (!results.length && failed.length) return res.status(502).json({ error: failed[0].error + (failed[0].calendar ? ' (' + failed[0].calendar + ' — is it shared with the service account?)' : ''), failed });
    return res.status(200).json({ ok: true, created: results.length, results, failed, skipped: noTarget, unreached });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
