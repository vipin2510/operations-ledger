import { describe, it, expect, vi } from 'vitest';

const users = [
  { email: 'boss@x.com', name: 'Boss', role: 'admin', active: true, calendarId: 'secret-cal' },
  { email: 'manish@x.com', name: 'Manish', role: 'intern', active: true, reportsTo: 'boss@x.com' },
  { email: 'gone@x.com', name: 'Gone', role: 'intern', active: false },
];
const roles = { admin: { label: 'Admin', perms: { users: true } }, intern: { label: 'Intern', perms: {} } };
vi.mock('./gate.js', () => ({
  requireGate: async () => true,
  loadAccess: async () => ({ users, roles }),
  saveAccess: async () => {},
}));
const { default: handler } = await import('./routes/access.js');
const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, setHeader() {} }; return r; };
const nonAdmin = { email: 'manish@x.com', role: 'intern', perms: { users: false } };

describe('access route', () => {
  it('lets anyone signed in see the team members at their level or below, read-only and without calendar IDs', async () => {
    const r = res(); await handler({ method: 'GET', query: {}, user: nonAdmin }, r);
    expect(r.code).toBe(200); expect(r.body.readOnly).toBe(true);
    expect(r.body.users.map(u => u.name)).toEqual(['Manish', 'Gone']);      // Boss (admin) ranks above an intern, so isn't shown
    expect(Object.keys(r.body.roles)).toEqual(['intern']);
    expect(JSON.stringify(r.body)).not.toContain('secret-cal');
  });
  it('does not let a non-admin change the team', async () => {
    const r = res(); await handler({ method: 'POST', body: { users }, user: nonAdmin }, r);
    expect(r.code).toBe(403);
  });
  it('gives admins the full list', async () => {
    const r = res(); await handler({ method: 'GET', query: {}, user: { email: 'boss@x.com', role: 'admin', perms: { users: true } } }, r);
    expect(r.body.users[0].calendarId).toBe('secret-cal');
  });
  it('gives everyone the active names for the assign-to suggestions (Manish the intern is in it)', async () => {
    const r = res(); await handler({ method: 'GET', query: { roster: '1' }, user: nonAdmin }, r);
    expect(r.body.roster).toEqual([{ name: 'Boss', role: 'admin', rank: 5 }, { name: 'Manish', role: 'intern', rank: 1 }]);
  });
});

describe('one person, one role', () => {
  const admin = { email: 'boss@x.com', role: 'admin', perms: { users: true } };
  const post = body => { const r = res(); return handler({ method: 'POST', body, user: admin }, r).then(() => r); };
  it('rejects the same email twice, and the same name twice (even with another role)', async () => {
    let r = await post({ users: [{ email: 'boss@x.com', name: 'Boss', role: 'admin' }, { email: 'BOSS@x.com', name: 'Boss 2', role: 'intern' }] });
    expect(r.code).toBe(400); expect(r.body.error).toMatch(/Duplicate user/);
    r = await post({ users: [{ email: 'boss@x.com', name: 'Sahil', role: 'admin' }, { email: 'other@x.com', name: ' sahil ', role: 'intern' }] });
    expect(r.code).toBe(400); expect(r.body.error).toMatch(/only one role/);
  });
  it('accepts a normal list', async () => {
    const r = await post({ users: [{ email: 'boss@x.com', name: 'Boss', role: 'admin' }, { email: 'other@x.com', name: 'Sahil', role: 'intern' }] });
    expect(r.code).toBe(200);
  });
});
