import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let rows = {};
vi.mock('./store.js', () => ({
  readRow: async (id, fb) => (id in rows ? structuredClone(rows[id]) : fb),
  writeRow: async (id, d) => { rows[id] = structuredClone(d); },
  withLock: (_id, fn) => Promise.resolve().then(fn),
}));
const { resolveUser, invalidateAccess } = await import('./gate.js');

const req = { headers: { authorization: 'Bearer tok' } };
function google(email) {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ aud: 'cid', exp: String(Math.floor(Date.now() / 1000) + 600), email, email_verified: 'true' }) }));
}
beforeEach(() => { rows = {}; invalidateAccess(); process.env.GOOGLE_CLIENT_ID = 'cid'; delete process.env.ALLOWED_EMAILS; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GOOGLE_CLIENT_ID; });

describe('login uses the users list in the database only', () => {
  it('an empty list admits nobody (no first-come admin, no env allow-list)', async () => {
    google('stranger@x.com');
    const r = await resolveUser(req);
    expect(r).toMatchObject({ ok: false, status: 403, notAllowed: true });
    expect(rows.access).toBeUndefined();
  });
  it('a seeded admin gets in with full rights; ALLOWED_EMAILS is ignored', async () => {
    process.env.ALLOWED_EMAILS = 'stranger@x.com';
    rows.access = { users: [{ email: 'boss@x.com', name: 'Boss', role: 'admin', active: true }], roles: {} };
    google('boss@x.com');
    expect(await resolveUser(req)).toMatchObject({ ok: true, user: { email: 'boss@x.com', role: 'admin' } });
    invalidateAccess(); google('stranger@x.com');
    expect(await resolveUser(req)).toMatchObject({ ok: false, status: 403 });
  });
  it('a deactivated user is refused', async () => {
    rows.access = { users: [{ email: 'old@x.com', role: 'developer', active: false }], roles: {} };
    google('old@x.com');
    expect((await resolveUser(req)).ok).toBe(false);
  });
});
