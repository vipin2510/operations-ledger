import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';

const users = [
  { email: 'vipin@x.com', name: 'Vipin ji', active: true, calendarId: 'vipin@x.com' },
  { email: 'aradhana@x.com', name: 'Aradhana', active: true, calendarId: 'cal-arad' },
  { email: 'off@x.com', name: 'Gone', active: false, calendarId: 'cal-gone' },
  { email: 'none@x.com', name: 'NoCal', active: true },
];
let connected = new Set();
vi.mock('./connectors.js', () => ({ connectedEmails: async () => connected, googleAccessToken: async e => 'tok-' + e }));
vi.mock('./gate.js', () => ({
  requireGate: async (req) => { req.user = req.user || { perms: { users: true } }; return true; },
  loadAccess: async () => ({ users }),
}));
const { default: handler, resolveTargets } = await import('./routes/calendar.js');

const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ client_email: 'bot@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });

describe('resolveTargets', () => {
  it('connected people get their own primary calendar; others fall back to a Calendar ID; shared calendar is always added', () => {
    const out = resolveTargets({ people: ['Vipin ji', 'Aradhana', 'Gone', 'NoCal', 'Stranger'] }, users, 'team@x.com', new Set(['vipin@x.com']));
    expect(out).toEqual({ users: ['vipin@x.com'], calendars: ['cal-arad', 'team@x.com'] });
    expect(resolveTargets({ people: ['vipin@x.com'] }, users, '', new Set(['vipin@x.com']))).toEqual({ users: ['vipin@x.com'], calendars: [] });
    expect(resolveTargets({ people: ['NoCal'] }, users, '')).toEqual({ users: [], calendars: [] });
  });
});

describe('calendar route', () => {
  const calls = [];
  beforeEach(() => {
    calls.length = 0; connected = new Set();
    process.env.GOOGLE_SERVICE_ACCOUNT = SA; delete process.env.GOOGLE_CALENDAR_ID;
    globalThis.fetch = vi.fn(async (url, opts) => {
      const u = String(url);
      if (u.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 't' }) };
      calls.push({ url: u, auth: opts && opts.headers && opts.headers.Authorization, body: opts && opts.body ? JSON.parse(opts.body) : null });
      if (u.includes(encodeURIComponent('cal-bad'))) return { ok: false, status: 404, json: async () => ({ error: { message: 'Not Found' } }) };
      return { ok: true, status: 200, json: async () => ({ id: 'e1', htmlLink: 'l', summary: 'Cal' }) };
    });
  });
  afterEach(() => { delete process.env.GOOGLE_SERVICE_ACCOUNT; delete process.env.GOOGLE_CALENDAR_ID; });

  it('reports setup status, and shows the service-account email only to admins', async () => {
    let r = res(); await handler({ method: 'GET', query: {} }, r);
    expect(r.body).toMatchObject({ configured: true, sharedCalendar: false, serviceAccountEmail: 'bot@proj.iam.gserviceaccount.com' });
    r = res(); await handler({ method: 'GET', query: {}, user: { perms: { users: false } } }, r);
    expect(r.body.serviceAccountEmail).toBeUndefined();
    delete process.env.GOOGLE_SERVICE_ACCOUNT;
    r = res(); await handler({ method: 'GET', query: {} }, r); expect(r.body.configured).toBe(false);
  });
  it('creates a task event on each assignee’s own calendar', async () => {
    const r = res();
    await handler({ method: 'POST', body: { events: [{ summary: 'Task: x', allDay: true, date: '2026-12-25', people: ['Vipin ji', 'Aradhana'] }] } }, r);
    expect(r.code).toBe(200); expect(r.body.created).toBe(2);
    expect(calls.map(c => decodeURIComponent(c.url.split('/calendars/')[1].split('/events')[0]))).toEqual(['vipin@x.com', 'cal-arad']);   // not connected → their Calendar ID
    expect(calls[0].body.start).toEqual({ date: '2026-12-25' }); expect(calls[0].body.end).toEqual({ date: '2026-12-26' });
  });
  it('uses a connected person’s own Google account (their token, their primary calendar)', async () => {
    connected = new Set(['vipin@x.com']);
    const r = res(); await handler({ method: 'POST', body: { events: [{ summary: 'x', allDay: true, date: '2026-12-25', people: ['Vipin ji'] }] } }, r);
    expect(r.body.created).toBe(1);
    expect(calls[0].url).toContain('/calendars/primary/events'); expect(calls[0].auth).toBe('Bearer tok-vipin@x.com');
  });
  it('works with connected people even when no service account is configured', async () => {
    connected = new Set(['vipin@x.com']); delete process.env.GOOGLE_SERVICE_ACCOUNT;
    const r = res(); await handler({ method: 'POST', body: { events: [{ summary: 'x', allDay: true, date: '2026-12-25', people: ['Vipin ji', 'Aradhana'] }] } }, r);
    expect(r.code).toBe(200); expect(r.body.created).toBe(1); expect(r.body.failed[0].error).toMatch(/service account/i);
  });
  it('also copies to the shared team calendar when one is set', async () => {
    process.env.GOOGLE_CALENDAR_ID = 'team@x.com';
    const r = res(); await handler({ method: 'POST', body: { events: [{ summary: 'Meet', start: '2026-12-25T10:00', people: ['Aradhana'] }] } }, r);
    expect(r.body.created).toBe(2); expect(calls[0].body.end.dateTime).toBe('2026-12-25T11:00:00');
  });
  it('says so when nobody involved has a calendar and there is no shared one', async () => {
    const r = res(); await handler({ method: 'POST', body: { events: [{ summary: 'x', allDay: true, date: '2026-12-25', people: ['NoCal'] }] } }, r);
    expect(r.code).toBe(400); expect(r.body.error).toMatch(/connect Google Calendar/);
  });
  it('keeps going when one calendar is not shared, and reports which failed', async () => {
    users.push({ email: 'bad@x.com', name: 'Bad', active: true, calendarId: 'cal-bad' });
    const r = res(); await handler({ method: 'POST', body: { events: [{ summary: 'x', allDay: true, date: '2026-12-25', people: ['Bad', 'Aradhana'] }] } }, r);
    users.pop();
    expect(r.code).toBe(200); expect(r.body.created).toBe(1); expect(r.body.failed[0].calendar).toBe('cal-bad');
  });
  it('tests a calendar for admins only', async () => {
    let r = res(); await handler({ method: 'GET', query: { test: 'cal-arad' } }, r); expect(r.body).toEqual({ ok: true, calendar: 'Cal' });
    r = res(); await handler({ method: 'GET', query: { test: 'cal-bad' } }, r); expect(r.body.ok).toBe(false);
    r = res(); await handler({ method: 'GET', query: { test: 'x' }, user: { perms: { users: false } } }, r); expect(r.code).toBe(403);
  });
});
