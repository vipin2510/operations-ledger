import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanRoles, cleanChains, roleRank, setRoleRanks, visiblePeople, applyPatch, DEFAULT_ROLES } from './access.js';

const U = (name, role, chain = '') => ({ email: name.toLowerCase() + '@x.com', name, role, chain, active: true });
const roles = cleanRoles({
  ...DEFAULT_ROLES,
  ca_head: { label: 'CA Head', rank: 4, perms: { users: true, projects: { view: 'all', edit: 'all' } }, seeBelow: true },
  clerk: { label: 'Clerk', rank: 1, perms: {}, seeBelow: false },
  auditor: { label: 'Auditor', rank: 2, perms: {}, seeChains: ['ca'] },
});
beforeEach(() => setRoleRanks(roles));
const users = [U('Ceo', 'ceo'), U('Admin', 'admin'), U('Mina', 'manager'), U('Dev', 'developer'), U('Ravi', 'ca_head', 'ca'), U('Kiran', 'clerk', 'ca'), U('Tina', 'intern', 'tender')];
const names = list => list.map(u => u.name);

describe('custom roles', () => {
  it('gives a created role its own level (1-4), never above the CEO, and never the right to manage the team', () => {
    expect(roleRank('ca_head')).toBe(4); expect(roleRank('clerk')).toBe(1);
    expect(roles.ca_head.perms.users).toBe(false);
    expect(cleanRoles({ x: { label: 'X', rank: 9 } }).x.rank).toBe(2);
    expect(roles.ceo.perms.users).toBe(true); expect(roles.admin.perms.users).toBe(true);
  });
  it('cleans chains', () => {
    expect(cleanChains({ ca: { label: 'CA office' }, main: { label: 'x' }, 'Bad Key': { label: 'x' } })).toEqual({ ca: { label: 'CA office' } });
  });
});

describe('who can see whom', () => {
  const see = (who, o) => names(visiblePeople(users.find(u => u.name === who), users, roles, o));
  it('admin and CEO see everybody', () => { expect(see('Ceo')).toHaveLength(users.length); expect(see('Admin')).toHaveLength(users.length); });
  it('a manager sees their own chain at their level and below — not the CA or tender offices', () => {
    expect(see('Mina')).toEqual(['Mina', 'Dev']);
  });
  it('different chains cannot see each other unless allowed', () => {
    expect(see('Ravi')).toEqual(['Ravi', 'Kiran']);               // CA head: own chain, below only
    expect(see('Kiran')).toEqual(['Kiran']);                       // clerk: may not see below, so only themselves
    expect(see('Tina')).toEqual(['Tina']);
  });
  it('a role can be allowed into another chain', () => {
    const aud = { ...U('Aud', 'auditor') };
    const all = [...users, aud];
    expect(names(visiblePeople(aud, all, roles))).toEqual(['Dev', 'Ravi', 'Kiran', 'Aud']);   // own chain at their level and below, plus everyone in the CA chain
  });
  it('for raising requests, people above (and the top level) are listed too', () => {
    expect(see('Mina', { withAbove: true })).toEqual(['Ceo', 'Admin', 'Mina', 'Dev']);
    expect(see('Kiran', { withAbove: true })).toEqual(['Ceo', 'Admin', 'Ravi', 'Kiran']);
  });
});

describe('giving work across chains', () => {
  const now = '2026-12-28T10:00:00.000Z';
  const me = chain => ({ email: 'ravi@x.com', name: 'Ravi', role: 'ca_head', chain, perms: roles.ca_head.perms });
  const run = who => applyPatch({ tasks: [], projects: [], meetings: [], people: [], approvals: [] },
    { upsert: { tasks: [{ id: 't1', title: 'Audit', assignees: who, status: 'todo' }] } }, { ...me('ca'), perms: { ...roles.ca_head.perms, tasks: { view: 'all', edit: 'all', create: true, delete: true } } }, now, { users, roles, chain: 'ca' });
  it('keeps people from another chain off your work, but allows your own chain and outsiders', () => {
    const r = run(['Kiran', 'Tina', 'Mina', 'Someone Outside']);
    expect(r.doc.tasks[0].assignees).toEqual(['Kiran', 'Someone Outside']);
  });
});

describe('access route with chains', () => {
  let stored;
  const mk = () => ({
    users: [U('Boss', 'admin'), U('Ceo', 'ceo'), U('Kiran', 'intern', 'ca')],
    roles: cleanRoles(DEFAULT_ROLES), chains: { ca: { label: 'CA office' } },
  });
  let handler;
  beforeEach(async () => {
    vi.resetModules();
    stored = mk();
    vi.doMock('./gate.js', () => ({ requireGate: async () => true, loadAccess: async () => stored, saveAccess: async a => { stored = { ...stored, ...a }; } }));
    handler = (await import('./routes/access.js')).default;
  });
  const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, setHeader() {} }; return r; };
  const ceo = { email: 'ceo@x.com', role: 'ceo', perms: { users: true } };
  const admin = { email: 'boss@x.com', role: 'admin', perms: { users: true } };
  const post = (body, user) => { const r = res(); return handler({ method: 'POST', body, user }, r).then(() => { return r; }); };
  const team = () => stored.users.map(u => ({ email: u.email, name: u.name, role: u.role, chain: u.chain }));

  it('lets the CEO create a role and a chain and put someone in it', async () => {
    const roles = { ...stored.roles, tender: { label: 'Tender clerk', rank: 2, perms: { tasks: { view: 'own', edit: 'own' } } } };
    const r = await post({ roles, chains: { ca: { label: 'CA office' }, tenders: { label: 'Tender office' } }, users: team().map(u => (u.name === 'Kiran' ? { ...u, role: 'tender', chain: 'tenders' } : u)) }, ceo);
    expect(r.code).toBe(200);
    expect(stored.roles.tender.rank).toBe(2); expect(stored.chains.tenders.label).toBe('Tender office');
    expect(stored.users.find(u => u.name === 'Kiran').chain).toBe('tenders');
  });
  it('does not let the CEO make an admin, or change one', async () => {
    let r = await post({ users: team().map(u => (u.name === 'Ceo' ? { ...u, role: 'admin' } : u)) }, ceo);
    expect(r.code).toBe(403);
    r = await post({ users: team().filter(u => u.name !== 'Boss') }, ceo);
    expect(r.code).toBe(200); expect(stored.users.some(u => u.name === 'Boss')).toBe(true);          // the admin was put back
    r = await post({ users: team().map(u => (u.name === 'Boss' ? { ...u, active: false } : u)) }, ceo);
    expect(stored.users.find(u => u.name === 'Boss').active).toBe(true);
  });
  it('lets an admin make an admin', async () => {
    const r = await post({ users: team().map(u => (u.name === 'Ceo' ? { ...u, role: 'admin' } : u)) }, admin);
    expect(r.code).toBe(200);
  });
  it('refuses to delete a chain that still has people, or a role that is still given', async () => {
    let r = await post({ chains: {} }, ceo);
    expect(r.code).toBe(400); expect(r.body.error).toMatch(/Unknown chain/);
    const roles = { ...stored.roles }; delete roles.intern;
    r = await post({ roles }, ceo);
    expect(r.code).toBe(400);
  });
  it('a clerk cannot reach the panel', async () => {
    const r = await post({ chains: {} }, { email: 'kiran@x.com', role: 'intern', perms: { users: false } });
    expect(r.code).toBe(403);
  });
});

describe('role home chain', () => {
  it('keeps the chain a role sits in (for the org chart), never for Admin/CEO', () => {
    const r = cleanRoles({ ...DEFAULT_ROLES, ca_office: { label: 'CA Office', rank: 3, chain: 'ca_office' }, odd: { label: 'Odd', chain: 'Bad Key' }, ceo: { ...DEFAULT_ROLES.ceo, chain: 'x' } });
    expect(r.ca_office.chain).toBe('ca_office'); expect(r.odd.chain).toBe(''); expect(r.ceo.chain).toBe(''); expect(r.admin.chain).toBe('');
  });
});
