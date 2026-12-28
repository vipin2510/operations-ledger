import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';

const users = [
  { email: 'vipin@x.com', name: 'Vipin ji', active: true, calendarId: 'vipin@x.com' },
  { email: 'aradhana@x.com', name: 'Aradhana', active: true, calendarId: 'cal-arad' },
  { email: 'off@x.com', name: 'Gone', active: false, calendarId: 'cal-gone' },
  { email: 'none@x.com', name: 'NoCal', active: true },
];
let connected = new Set();
vi.mock('./connectors.js', () => ({ connectedEmails: async () => connected, googleAccessToken: async e => { if (!connected.has(e)) throw new Error('not connected'); return 'tok-' + e; } }));
vi.mock('./gate.js', () => ({
  requireGate: async (req) => { req.user = req.user || { perms: { users: true } }; return true; },
  loadAccess: async () => ({ users }),
}));
const logRows = {};
vi.mock('./store.js', () => ({ readRow: async (id, d) => logRows[id] ?? d, writeRow: async (id, v) => { logRows[id] = v; }, withLock: (id, fn) => fn() }));
const { default: handler, resolveTargets, unreachedPeople } = await import('./routes/calendar.js');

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
  const as = (email, events) => ({ method: 'POST', user: { email, perms: {} }, body: { events } });
  const ev = people => [{ summary: 'Task: x', allDay: true, date: '2026-12-25', people }];
  const calOf = c => decodeURIComponent(c.url.split('/calendars/')[1].split('/events')[0]);

  it('adds only to the calendar of whoever pressed the button, even if others are listed on the event', async () => {
    const r = res();
    await handler(as('vipin@x.com', ev(['Vipin ji', 'Aradhana'])), r);
    expect(r.code).toBe(200); expect(r.body.created).toBe(1);
    expect(calls.map(calOf)).toEqual(['vipin@x.com']);                  // not connected → their own Calendar ID; Aradhana is untouched
    expect(calls[0].body.start).toEqual({ date: '2026-12-25' }); expect(calls[0].body.end).toEqual({ date: '2026-12-26' });
  });
  it('uses the caller’s own connected Google account (their token, their primary calendar)', async () => {
    connected = new Set(['vipin@x.com', 'aradhana@x.com']);
    const r = res(); await handler(as('vipin@x.com', ev(['Aradhana'])), r);
    expect(r.body.created).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/calendars/primary/events'); expect(calls[0].auth).toBe('Bearer tok-vipin@x.com');
  });
  it('works for a connected caller even when no service account is configured', async () => {
    connected = new Set(['vipin@x.com']); delete process.env.GOOGLE_SERVICE_ACCOUNT;
    const r = res(); await handler(as('vipin@x.com', ev(['Vipin ji', 'Aradhana'])), r);
    expect(r.code).toBe(200); expect(r.body.created).toBe(1); expect(r.body.failed).toEqual([]);
  });
  it('does not copy to the shared team calendar', async () => {
    process.env.GOOGLE_CALENDAR_ID = 'team@x.com';
    const r = res(); await handler(as('aradhana@x.com', [{ summary: 'Meet', start: '2026-12-25T10:00', people: ['Aradhana'] }]), r);
    expect(r.body.created).toBe(1); expect(calls.map(calOf)).toEqual(['cal-arad']); expect(calls[0].body.end.dateTime).toBe('2026-12-25T11:00:00');
  });
  it('tells the caller to connect their own calendar when they have none', async () => {
    const r = res(); await handler(as('none@x.com', ev(['Vipin ji'])), r);
    expect(r.code).toBe(400); expect(r.body.error).toMatch(/Connect your own Google Calendar/);
    expect(calls).toHaveLength(0);
  });
  it('reports the failure when the caller’s calendar is not shared', async () => {
    users.push({ email: 'bad@x.com', name: 'Bad', active: true, calendarId: 'cal-bad' });
    const r = res(); await handler(as('bad@x.com', ev(['Bad', 'Aradhana'])), r);
    users.pop();
    expect(r.code).toBe(502); expect(r.body.failed[0].calendar).toBe('cal-bad');
  });
  it('"whole calendar" puts it on the sender, the people on the task at their level or below, and the shared team calendar', async () => {
    process.env.GOOGLE_CALENDAR_ID = 'team@x.com';
    users.push({ email: 'boss@x.com', name: 'Boss', role: 'admin', active: true, calendarId: 'cal-boss' });
    const r = res();
    await handler({ method: 'POST', user: { email: 'vipin@x.com', role: 'developer', perms: {} }, body: { scope: 'all', events: ev(['Vipin ji', 'Aradhana', 'Boss', 'Outsider']) } }, r);
    users.pop();
    expect(r.code).toBe(200);
    expect(calls.map(calOf).sort()).toEqual(['cal-arad', 'team@x.com', 'vipin@x.com']);      // not Boss (ranks above), not someone who isn't a user
  });
  it('on one task, those not connected get ONE warning and everybody else still gets the event', async () => {
    process.env.GOOGLE_CALENDAR_ID = '';
    users.push({ email: 'dev2@x.com', name: 'Dev Two', role: 'intern', active: true });
    const r = res();
    await handler({ method: 'POST', user: { email: 'vipin@x.com', role: 'manager', perms: {} }, body: { scope: 'all', events: ev(['Aradhana', 'NoCal', 'Dev Two']) } }, r);
    users.pop();
    expect(r.code).toBe(200);
    expect(calls.map(calOf).sort()).toEqual(['cal-arad', 'vipin@x.com']);
    expect(r.body.unreached.sort()).toEqual(['Dev Two', 'NoCal']);
  });
  describe('clearing your own calendar for a date range', () => {
    const items = n => Array.from({ length: n }, (_, i) => ({ id: 'ev' + i, summary: 'Event ' + i, status: 'confirmed', start: { dateTime: '2026-12-2' + (i % 9) + 'T10:00:00+05:30' } }));
    const run = async (body, user = { email: 'vipin@x.com', perms: {} }) => { const r = res(); await handler({ method: 'POST', user, body: { action: 'clear', ...body } }, r); return r; };
    let deletes, listUrls;
    const mockGoogle = n => {
      deletes = []; listUrls = []; connected = new Set(['vipin@x.com']);
      globalThis.fetch = vi.fn(async (url, opts) => {
        const u = String(url);
        if (opts && opts.method === 'DELETE') { deletes.push(decodeURIComponent(u.split('/events/')[1].split('?')[0])); return { ok: true, status: 204, json: async () => ({}) }; }
        listUrls.push(u);
        return { ok: true, status: 200, json: async () => ({ items: items(n) }) };
      });
    };
    it('previews first: how many events, and a few titles — and deletes nothing', async () => {
      connected = new Set(['vipin@x.com']); mockGoogle(3);
      const r = await run({ from: '2026-12-01', to: '2026-12-31' });
      expect(r.code).toBe(200); expect(r.body.count).toBe(3); expect(r.body.sample[0].summary).toBe('Event 0'); expect(deletes).toEqual([]);
      const q = new URL(listUrls[0]).searchParams;
      expect(q.get('timeMin')).toBe('2026-12-01T00:00:00+05:30'); expect(q.get('timeMax')).toBe('2027-01-01T00:00:00+05:30');   // the whole of the last day is included
      expect(listUrls[0]).toContain('/calendars/primary/events');          // always the caller's own primary calendar
    });
    it('deletes every event in the range when the count matches the preview', async () => {
      mockGoogle(3);
      const r = await run({ from: '2026-12-01', to: '2026-12-31', confirm: true, expect: 3 });
      expect(r.code).toBe(200); expect(r.body.deleted).toBe(3); expect(r.body.failed).toBe(0); expect(deletes.sort()).toEqual(['ev0', 'ev1', 'ev2']);
    });
    it('ignores Google birthday events (they cannot be deleted) so the count can reach zero', async () => {
      mockGoogle(2);
      const inner = globalThis.fetch;
      globalThis.fetch = vi.fn(async (url, opts) => {
        if (opts && opts.method === 'DELETE') return inner(url, opts);
        const r = await inner(url, opts); const d = await r.json();
        return { ok: true, status: 200, json: async () => ({ items: [...d.items, { id: 'bd1', summary: 'Happy birthday!', status: 'confirmed', eventType: 'birthday', start: { date: '2026-12-05' } }] }) };
      });
      const p = await run({ from: '2026-12-01', to: '2026-12-31' });
      expect(p.body.count).toBe(2);
      const r = await run({ from: '2026-12-01', to: '2026-12-31', confirm: true, expect: 2 });
      expect(r.body.deleted).toBe(2); expect(r.body.remaining).toBe(0); expect(deletes).not.toContain('bd1');
    });
    it('deletes nothing if the calendar changed since the preview', async () => {
      mockGoogle(4);
      const r = await run({ from: '2026-12-01', to: '2026-12-31', confirm: true, expect: 3 });
      expect(r.code).toBe(409); expect(deletes).toEqual([]);
    });
    it('records every round in the audit log (who, whose calendar, counts, titles) and only an admin can read it', async () => {
      mockGoogle(2); delete logRows.calendar_clear_log;
      await run({ from: '2026-12-01', to: '2026-12-31', confirm: true, expect: 2 });
      const row = logRows.calendar_clear_log.runs[0];
      expect(row).toMatchObject({ by: 'vipin@x.com', calendar: 'vipin@x.com', from: '2026-12-01', to: '2026-12-31', deleted: 2, failed: 0, left: 0 });
      expect(row.items.map(i => i.summary).sort()).toEqual(['Event 0', 'Event 1']);
      const g = async (user, q) => { const r = res(); await handler({ method: 'GET', user, query: q }, r); return r; };
      const ok = await g({ email: 'boss@x.com', perms: { users: true } }, { clearlog: '1' });
      expect(ok.body.deleted).toBe(2); expect(ok.body.rounds).toBe(1); expect(ok.body.runs[0].items).toHaveLength(2);
      expect((await g({ email: 'boss@x.com', perms: { users: true } }, { clearlog: 'someone@else.com' })).body.rounds).toBe(0);
      expect((await g({ email: 'vipin@x.com', perms: {} }, { clearlog: '1' })).code).toBe(403);
    });
    it('a big range is deleted in rounds: each call does what fits in the time budget and reports how many are left', async () => {
      mockGoogle(60); process.env.CLEAR_BUDGET_MS = '0';
      try {
        const r = await run({ from: '2026-01-01', to: '2026-12-31', confirm: true, expect: 60 });
        expect(r.code).toBe(200); expect(r.body.deleted).toBe(3); expect(r.body.remaining).toBe(57); expect(r.body.more).toBe(true);
        const r2 = await run({ from: '2026-01-01', to: '2026-12-31', confirm: true, resume: true });      // no exact-count check when carrying on
        expect(r2.code).toBe(200); expect(r2.body.deleted).toBe(3);
        process.env.CLEAR_BUDGET_MS = '60000';
        const r3 = await run({ from: '2026-01-01', to: '2026-12-31', confirm: true, resume: true });
        expect(r3.body.remaining).toBe(0); expect(r3.body.more).toBe(false);
      } finally { delete process.env.CLEAR_BUDGET_MS; }
    });
    it('retries when Google says slow down (429)', async () => {
      deletes = []; let first = true; connected = new Set(['vipin@x.com']);
      globalThis.fetch = vi.fn(async (url, opts) => {
        if (opts && opts.method === 'DELETE') { if (first) { first = false; return { ok: false, status: 429, json: async () => ({ error: { message: 'Rate Limit Exceeded' } }) }; } deletes.push('x'); return { ok: true, status: 204, json: async () => ({}) }; }
        return { ok: true, status: 200, json: async () => ({ items: items(1) }) };
      });
      const r = await run({ from: '2026-12-01', to: '2026-12-31', confirm: true, expect: 1 });
      expect(r.body.deleted).toBe(1); expect(r.body.failed).toBe(0);
    });
    it('lets an admin clear another person\u2019s calendar (their token), but nobody else, nor view-as, nor non-members', async () => {
      mockGoogle(2); connected = new Set(['vipin@x.com', 'aradhana@x.com']);
      const admin = { email: 'boss@x.com', perms: { users: true } };
      const tokens = [];
      const f = globalThis.fetch; globalThis.fetch = vi.fn(async (u, o) => { tokens.push(o.headers.Authorization); return f(u, o); });
      let r = await run({ from: '2026-12-01', to: '2026-12-31', target: 'Aradhana@x.com', confirm: true, expect: 2 }, admin);
      expect(r.code).toBe(200); expect(r.body.deleted).toBe(2); expect(new Set(tokens)).toEqual(new Set(['Bearer tok-aradhana@x.com']));
      expect((await run({ from: '2026-12-01', to: '2026-12-31', target: 'aradhana@x.com' }, { email: 'vipin@x.com', perms: {} })).code).toBe(403);
      expect((await run({ from: '2026-12-01', to: '2026-12-31', target: 'aradhana@x.com' }, { ...admin, viewAs: 'manager' })).code).toBe(403);
      expect((await run({ from: '2026-12-01', to: '2026-12-31', target: 'stranger@x.com' }, admin)).code).toBe(400);
      expect((await run({ from: '2026-12-01', to: '2026-12-31', target: 'off@x.com' }, admin)).code).toBe(400);      // inactive
      r = await run({ from: '2026-12-01', to: '2026-12-31', target: 'none@x.com' }, admin);                          // on the team but never connected
      expect(r.code).toBe(400); expect(r.body.error).toMatch(/not connected/);
    });
    it('refuses a missing, backwards or over-long range, too many events, and someone who has not connected', async () => {
      mockGoogle(1);
      expect((await run({ from: '', to: '2026-12-31' })).code).toBe(400);
      expect((await run({ from: '2026-12-31', to: '2026-12-01' })).code).toBe(400);
      expect((await run({ from: '2000-01-01', to: '2026-12-31', confirm: true, expect: 1 })).code).toBe(400);
      mockGoogle(1);
      expect(deletes).toEqual([]);
      connected = new Set();
      const r = await run({ from: '2026-12-01', to: '2026-12-31' }, { email: 'aradhana@x.com', perms: {} });
      expect(r.code).toBe(400);
    });
  });
  it('tests a calendar for admins only', async () => {
    let r = res(); await handler({ method: 'GET', query: { test: 'cal-arad' } }, r); expect(r.body).toEqual({ ok: true, calendar: 'Cal' });
    r = res(); await handler({ method: 'GET', query: { test: 'cal-bad' } }, r); expect(r.body.ok).toBe(false);
    r = res(); await handler({ method: 'GET', query: { test: 'x' }, user: { perms: { users: false } } }, r); expect(r.code).toBe(403);
  });
});

describe('unreachedPeople', () => {
  it('names everyone on a task who has no calendar — one list — even when others do', () => {
    expect(unreachedPeople({ people: ['Vipin ji', 'Aradhana', 'NoCal', 'Stranger', 'nocal'] }, users, new Set(['vipin@x.com']))).toEqual(['NoCal', 'Stranger']);
    expect(unreachedPeople({ people: ['vipin@x.com'] }, users, new Set(['vipin@x.com']))).toEqual([]);
  });
});
