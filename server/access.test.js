import { describe, it, expect } from 'vitest';
import { DEFAULT_ROLES, applyPatch, filterDoc, cleanRoles, cleanPerms, isMyProject, isMyApproval } from './access.js';
import { makePatch, isEmptyPatch } from '../shared/patch.js';

const U = (role, name, email = name.toLowerCase() + '@x.com') => ({ email, name, role, perms: DEFAULT_ROLES[role].perms });
const admin = U('admin', 'Root'), mgr = U('manager', 'Meera'), dev = U('developer', 'Dev'), intern = U('intern', 'Inti');

const base = () => ({
  pipelines: { ai: { label: 'AI', stages: [] } }, targets: { Meera: 5 },
  projects: [
    { id: 'p1', name: 'Mine', assignee: 'Dev', value: 500, firms: [{ firm: 'F', value: 500 }], status: 'pending', stages: {}, steps: [] },
    { id: 'p2', name: 'Other', assignee: 'Someone', value: 900, status: 'pending', stages: {}, steps: [] },
  ],
  tasks: [
    { id: 't1', title: 'Dev task', assignees: ['Dev'], status: 'open' },
    { id: 't2', title: 'Other task', assignees: ['Someone'], status: 'open' },
  ],
  meetings: [{ id: 'm1', title: 'Sync' }], people: [{ id: 'u1', name: 'Dev' }], activity: [],
});
const edit = (doc, fn) => { const c = structuredClone(doc); fn(c); return makePatch(doc, c); };

describe('patch', () => {
  it('only carries what changed', () => {
    const d = base(); const patch = edit(d, c => { c.projects[0].status = 'done'; });
    expect(patch.upsert.projects.map(x => x.id)).toEqual(['p1']);
    expect(patch.upsert.tasks).toBeUndefined();
    expect(isEmptyPatch(makePatch(d, structuredClone(d)))).toBe(true);
  });
});

describe('reading', () => {
  it('developer sees only their own projects/tasks and no money or targets', () => {
    const v = filterDoc(base(), dev);
    expect(v.projects.map(p => p.id)).toEqual(['p1']);
    expect(v.projects[0].value).toBe(0);
    expect(v.projects[0].firms[0].value).toBe(0);
    expect(v.tasks.map(t => t.id)).toEqual(['t1']);
    expect(v.targets).toEqual({});
  });
  it('intern sees own work but no meetings/people; manager sees everything', () => {
    const i = filterDoc(base(), intern);
    expect(i.meetings).toEqual([]); expect(i.people).toEqual([]);
    const m = filterDoc(base(), mgr);
    expect(m.projects).toHaveLength(2); expect(m.projects[0].value).toBe(500); expect(m.targets).toEqual({ Meera: 5 });
  });
});

describe('writing', () => {
  it('admin can do everything, including section changes', () => {
    const d = base();
    const r = applyPatch(d, edit(d, c => { c.pipelines.gem = { label: 'GeM' }; c.projects.push({ id: 'p3', name: 'New' }); }), admin);
    expect(r.denied).toEqual([]); expect(r.doc.pipelines.gem).toBeTruthy(); expect(r.doc.projects).toHaveLength(3);
  });
  it('manager cannot change pipelines but can edit any project', () => {
    const d = base();
    const r = applyPatch(d, edit(d, c => { c.pipelines.gem = { label: 'GeM' }; c.projects[1].status = 'done'; }), mgr);
    expect(r.denied).toContain('pipelines'); expect(r.doc.pipelines.gem).toBeUndefined();
    expect(r.doc.projects[1].status).toBe('done');
  });
  it('developer edits own project but not others, cannot create or delete projects', () => {
    const d = base(); const view = filterDoc(d, dev);
    const own = applyPatch(d, edit(view, c => { c.projects[0].status = 'in_progress'; }), dev);
    expect(own.doc.projects[0].status).toBe('in_progress'); expect(own.denied).toEqual([]);
    const forged = applyPatch(d, { upsert: { projects: [{ ...d.projects[1], status: 'done' }, { id: 'px', name: 'sneaky' }] }, remove: { projects: ['p1'] } }, dev);
    expect(forged.doc.projects[1].status).toBe('pending');
    expect(forged.doc.projects.find(p => p.id === 'px')).toBeUndefined();
    expect(forged.doc.projects.find(p => p.id === 'p1')).toBeTruthy();
    expect(forged.denied).toHaveLength(3);
  });
  it('a developer cannot change money, even by sending it', () => {
    const d = base();
    const r = applyPatch(d, { upsert: { projects: [{ ...d.projects[0], value: 1, firms: [{ firm: 'F', value: 1 }] }] } }, dev);
    expect(r.doc.projects[0].value).toBe(500); expect(r.doc.projects[0].firms[0].value).toBe(500);
  });
  it('everyone can create a task, interns included, and it lands on them when no assignee is given', () => {
    const d = base();
    const t = { id: 'tn', title: 'New', assignees: ['Dev'] };
    expect(applyPatch(d, { upsert: { tasks: [t] } }, dev).doc.tasks.find(x => x.id === 'tn').createdBy).toBe(dev.email);
    const mine = applyPatch(d, { upsert: { tasks: [{ id: 'ti', title: 'Mine', assignees: ['Inti'] }, { id: 'tb', title: 'Blank', assignees: [] }] } }, intern);
    expect(mine.denied).toHaveLength(0);
    expect(mine.doc.tasks.find(x => x.id === 'ti').createdBy).toBe(intern.email);
    expect(mine.doc.tasks.find(x => x.id === 'tb').assignees).toEqual(['Inti']);
    expect(filterDoc(mine.doc, intern).tasks.map(x => x.id)).toEqual(expect.arrayContaining(['ti', 'tb']));
  });
  it('even an old saved role with “create tasks” switched off cannot stop anyone creating tasks', () => {
    expect(cleanPerms({ tasks: { view: 'own', edit: 'own', create: false } }).tasks.create).toBe(true);
  });
  it('intern can move their own task but not a colleague’s', () => {
    const d = base(); d.tasks[0].assignees = ['Inti'];
    const r = applyPatch(d, { upsert: { tasks: [{ ...d.tasks[0], column: 'doing' }, { ...d.tasks[1], column: 'done' }] } }, intern);
    expect(r.doc.tasks[0].column).toBe('doing'); expect(r.doc.tasks[1].column).toBeUndefined(); expect(r.denied).toEqual(['task:t2']);
  });
  it('intern cannot edit a project but can still comment and log time on it', () => {
    const d = base(); d.projects[0].assignee = 'Inti';
    const r = applyPatch(d, { upsert: { projects: [{ ...d.projects[0], status: 'done', name: 'HACK',
      comments: [{ id: 'c1', text: 'on it', by: 'someone-else@x.com' }], timeLogs: [{ id: 'l1', hours: 2, date: '2026-12-20' }] }] } }, intern);
    const p = r.doc.projects[0];
    expect(p.status).toBe('pending'); expect(p.name).toBe('Mine');
    expect(p.comments[0]).toMatchObject({ text: 'on it', by: intern.email });      // author can't be forged
    expect(p.timeLogs[0]).toMatchObject({ hours: 2, by: intern.email });
  });
  it('comments are append-only except for admins', () => {
    const d = base(); d.projects[0].comments = [{ id: 'c0', text: 'old', by: 'a@x.com', at: 'x' }];
    const gone = applyPatch(d, { upsert: { projects: [{ ...d.projects[0], comments: [] }] } }, dev);
    expect(gone.doc.projects[0].comments).toHaveLength(1);
    const adm = applyPatch(d, { upsert: { projects: [{ ...d.projects[0], comments: [] }] } }, admin);
    expect(adm.doc.projects[0].comments).toHaveLength(0);
  });
  it('rejects absurd time logs', () => {
    const d = base();
    const r = applyPatch(d, { upsert: { tasks: [{ ...d.tasks[0], timeLogs: [{ id: 'a', hours: 99 }, { id: 'b', hours: -1 }, { id: 'c', hours: 1.5 }] }] } }, dev);
    expect(r.doc.tasks[0].timeLogs.map(l => l.hours)).toEqual([1.5]);
  });
  it('records an activity trail with the real user', () => {
    const d = base();
    const r = applyPatch(d, edit(d, c => { c.projects[1].status = 'done'; c.projects[1].assignee = 'Meera'; }), mgr);
    expect(r.doc.activity.map(e => e.kind)).toEqual(['status', 'assign']);
    expect(r.doc.activity[0]).toMatchObject({ by: mgr.email, entityId: 'p2' });
  });
  it('meetings/people and targets obey their levels', () => {
    const d = base();
    expect(applyPatch(d, { upsert: { meetings: [{ id: 'm2', title: 'x' }] } }, dev).denied).toEqual(['meetings']);
    expect(applyPatch(d, { replace: { targets: { Meera: 9 } } }, dev).denied).toEqual(['targets']);
    expect(applyPatch(d, { replace: { targets: { Meera: 9 } } }, mgr).doc.targets.Meera).toBe(9);
  });
});

describe('roles', () => {
  it('ceo sees everything including money and can manage the team, but is not a system role', () => {
    const ceo = DEFAULT_ROLES.ceo;
    expect(ceo.label).toBe('CEO'); expect(ceo.system).toBeUndefined();
    expect(ceo.perms.financials).toBe(true); expect(ceo.perms.users).toBe(true);
    const doc = { projects: [{ id: 'p1', name: 'A', value: 500, assignee: 'Zed' }], tasks: [], people: [], meetings: [], targets: {}, activity: [] };
    expect(filterDoc(doc, U('ceo', 'Chief')).projects[0].value).toBe(500);
    expect(cleanRoles(DEFAULT_ROLES).ceo.perms.projects.edit).toBe('all');
  });
  it('admin is always present and unrestricted; bad input collapses to least privilege', () => {
    const r = cleanRoles({ viewer: { label: 'Viewer', perms: { projects: { view: 'all' } } }, admin: { label: 'x', perms: {} } });
    expect(r.admin.perms.users).toBe(true);
    expect(r.viewer.perms.projects.edit).toBe('none'); expect(r.viewer.perms.pipelines).toBe(false);
    expect(cleanPerms({ projects: { view: 'bogus', create: 'yes' } }).projects).toEqual({ view: 'none', edit: 'none', create: false, delete: false });
  });
});

describe('a person only gets the pipelines of the projects allotted to them', () => {
  const doc = { pipelines: { ai: { label: 'AI', stages: [] }, gem: { label: 'GeM', stages: [] }, chips: { label: 'Chips', stages: [] } },
    projects: [{ id: 'a', name: 'A', pipeline: 'ai', assignee: 'Dev', steps: [] }, { id: 'b', name: 'B', pipeline: 'gem', assignee: 'Other', members: ['Dev'], steps: [] }, { id: 'c', name: 'C', pipeline: 'chips', assignee: 'Other', steps: [] }], tasks: [] };
  it('own-scope users see only their projects (owner or team member) and just those pipelines', () => {
    const f = filterDoc(doc, { email: 'd@x.com', name: 'Dev', role: 'developer', perms: DEFAULT_ROLES.developer.perms });
    expect(f.projects.map(x => x.id)).toEqual(['a', 'b']);
    expect(Object.keys(f.pipelines)).toEqual(['ai', 'gem']);
  });
  it('managers and above still get every pipeline', () => {
    expect(Object.keys(filterDoc(doc, { email: 'm@x.com', name: 'Mira', role: 'manager', perms: DEFAULT_ROLES.manager.perms }).pipelines)).toEqual(['ai', 'gem', 'chips']);
  });
});

describe('roles below developer can never create a project', () => {
  const mk = (role, create) => ({ email: 'a@x.com', name: 'A', role, perms: { ...DEFAULT_ROLES[role].perms, projects: { ...DEFAULT_ROLES[role].perms.projects, create } } });
  const add = u => applyPatch({ projects: [] }, { upsert: { projects: [{ id: 'n', name: 'New', steps: [] }] } }, u).doc.projects.length;
  it('an intern cannot, even if their role settings say create is on; developer+ follow their settings', () => {
    expect(add(mk('intern', true))).toBe(0);
    expect(add(mk('developer', false))).toBe(0);
    expect(add(mk('developer', true))).toBe(1);
    expect(add(mk('manager', true))).toBe(1);
    expect(add(mk('admin', true))).toBe(1);
  });
});

describe('nobody can assign above their own role — they raise a request', () => {
  const users = [
    { email: 'boss@x.com', name: 'Boss', role: 'admin' }, { email: 'mgr@x.com', name: 'Mira', role: 'manager' },
    { email: 'dev@x.com', name: 'Dev', role: 'developer' }, { email: 'dev2@x.com', name: 'Dee', role: 'developer' }, { email: 'int@x.com', name: 'Ian', role: 'intern' },
  ];
  const actor = (role, name, email) => ({ email, name, role, perms: DEFAULT_ROLES[role].perms });
  const proj = (extra = {}) => ({ id: 'p1', name: 'Forest', assignee: 'Dev', members: ['Dev'], steps: [], createdBy: 'dev@x.com', ...extra });

  it('a developer adding a manager to a project they own gets a pending request, not the assignment', () => {
    const doc = { projects: [proj()] };
    const patch = { upsert: { projects: [proj({ members: ['Dev', 'Mira', 'Dee'] })] } };
    const r = applyPatch(doc, patch, actor('developer', 'Dev', 'dev@x.com'), '2026-12-22T00:00:00Z', { users });
    const p = r.doc.projects[0];
    expect(p.members).toEqual(['Dev', 'Dee']);                       // peer allowed, manager stripped
    expect(p.requests.map(x => x.name)).toEqual(['Mira']);
    expect(p.requests[0]).toMatchObject({ by: 'dev@x.com', byName: 'Dev' });
    expect(r.requested).toEqual([{ name: 'Mira', item: 'Forest' }]);
    expect(r.doc.activity.some(e => e.kind === 'request')).toBe(true);
  });
  it('the same goes for task assignees and for owners and step owners, and on existing projects', () => {
    const t = applyPatch({ tasks: [] }, { upsert: { tasks: [{ id: 't1', title: 'x', assignees: ['Dev', 'Boss'] }] } }, actor('developer', 'Dev', 'dev@x.com'), undefined, { users });
    expect(t.doc.tasks[0].assignees).toEqual(['Dev']); expect(t.requested[0].name).toBe('Boss');
    const q = applyPatch({ projects: [proj()] }, { upsert: { projects: [proj({ assignee: 'Mira', steps: [{ id: 's', text: 'a', assignee: 'Boss' }] })] } }, actor('developer', 'Dev', 'dev@x.com'), undefined, { users });
    expect(q.doc.projects[0].assignee).toBe(''); expect(q.doc.projects[0].steps[0].assignee).toBe('');
    expect(q.doc.projects[0].requests.map(x => x.name).sort()).toEqual(['Boss', 'Mira']);
  });
  it('a manager (or the person themselves) can add the higher person; equals and lowers are always fine', () => {
    const doc = { projects: [proj()] };
    const add = (who, role, name, email, member) => applyPatch(doc, { upsert: { projects: [proj({ members: ['Dev', member] })] } }, actor(role, name, email), undefined, { users }).doc.projects[0].members;
    expect(add(0, 'manager', 'Mira', 'mgr@x.com', 'Mira')).toContain('Mira');
    expect(add(0, 'manager', 'Mira', 'mgr@x.com', 'Dee')).toContain('Dee');
    expect(add(0, 'admin', 'Boss', 'boss@x.com', 'Boss')).toContain('Boss');
    expect(add(0, 'manager', 'Mira', 'mgr@x.com', 'Boss')).not.toContain('Boss');    // manager cannot put the admin on it
  });
  it('approving a request (adding the person) clears it; dismissing removes it; the client cannot invent requests', () => {
    const withReq = proj({ requests: [{ id: 'r1', name: 'Mira', by: 'dev@x.com', byName: 'Dev', at: 'x' }] });
    const doc = { projects: [withReq] };
    const ok = applyPatch(doc, { upsert: { projects: [{ ...withReq, members: ['Dev', 'Mira'] }] } }, actor('manager', 'Mira', 'mgr@x.com'), undefined, { users }).doc.projects[0];
    expect(ok.members).toContain('Mira'); expect(ok.requests).toEqual([]);
    const gone = applyPatch(doc, { upsert: { projects: [{ ...withReq, requests: [] }] } }, actor('developer', 'Dev', 'dev@x.com'), undefined, { users }).doc.projects[0];
    expect(gone.requests).toEqual([]);
    const fake = applyPatch({ projects: [proj()] }, { upsert: { projects: [proj({ requests: [{ id: 'z', name: 'Boss' }] })] } }, actor('developer', 'Dev', 'dev@x.com'), undefined, { users }).doc.projects[0];
    expect(fake.requests).toEqual([]);
  });
  it('members see the project (own scope), and the retired project docs are neither written nor lost', () => {
    expect(isMyProject({ assignee: 'x', members: ['Dev'] }, { name: 'Dev', email: 'd@x.com' })).toBe(true);
    expect(isMyProject({ assignee: 'x', members: ['Dee'] }, { name: 'Dev', email: 'd@x.com' })).toBe(false);
    const kept = { ...proj(), docs: '# Old plan', docsAt: '2026-12-01T00:00:00Z', docsBy: 'Dev' };
    const r = applyPatch({ projects: [kept] }, { upsert: { projects: [{ ...kept, docs: 'tampered', notes: 'n' }] } }, actor('developer', 'Dev', 'dev@x.com'), '2026-12-22T01:00:00Z', { users }).doc.projects[0];
    expect(r.docs).toBe('# Old plan'); expect(r.docsBy).toBe('Dev'); expect(r.notes).toBe('n');       // existing text survives, nobody can change it any more
    expect(applyPatch({ projects: [] }, { upsert: { projects: [proj({ docs: 'x' })] } }, actor('manager', 'Meera', 'm@x.com'), '2026-12-22T01:00:00Z', { users }).doc.projects[0].docs).toBeUndefined();
  });
});

describe('owner and assignees', () => {
  it('records who created a task (its owner) and keeps it when someone else edits', () => {
    const d = base();
    const r = applyPatch(d, { upsert: { tasks: [{ id: 'to', title: 'Owned', assignees: ['Dev', 'Someone Outside'] }] } }, mgr);
    const t = r.doc.tasks.find(x => x.id === 'to');
    expect(t.createdBy).toBe(mgr.email); expect(t.createdByName).toBe('Meera');
    const r2 = applyPatch(r.doc, { upsert: { tasks: [{ ...t, createdByName: 'Hacker', title: 'Owned 2' }] } }, admin);
    expect(r2.doc.tasks.find(x => x.id === 'to').createdByName).toBe('Meera');
  });
  it('adds someone new who is given work to People — even when the sender cannot edit People', () => {
    const d = base();
    const ctx = { users: [{ email: dev.email, name: 'Dev', role: 'developer', active: true }] };
    const r = applyPatch(d, { upsert: { tasks: [{ id: 'tx', title: 'X', assignees: ['Inti', 'Rakesh Outsider', 'Dev'] }] } }, intern, undefined, ctx);
    const names = r.doc.people.map(p => p.name);
    expect(names).toContain('Rakesh Outsider');
    expect(names.filter(n => n === 'Dev').length).toBe(d.people.filter(x => x.name === 'Dev').length);          // a team member isn't added again
    const again = applyPatch(r.doc, { upsert: { tasks: [{ id: 'ty', title: 'Y', assignees: ['rakesh outsider'] }] } }, intern, undefined, ctx);
    expect(again.doc.people.filter(p => p.name.toLowerCase() === 'rakesh outsider')).toHaveLength(1);   // not twice
  });
});

describe('deleting projects', () => {
  const ceo = U('ceo', 'Chief');
  it('only Admin and CEO can delete a project — a manager cannot, even if the role says so', () => {
    const d = base(); const id = d.projects[0].id;
    const wide = { ...mgr, perms: { ...mgr.perms, projects: { view: 'all', edit: 'all', create: true, delete: true } } };
    expect(applyPatch(d, { remove: { projects: [id] } }, wide).doc.projects.find(p => p.id === id)).toBeTruthy();
    expect(applyPatch(d, { remove: { projects: [id] } }, mgr).doc.projects.find(p => p.id === id)).toBeTruthy();
    expect(applyPatch(d, { remove: { projects: [id] } }, admin).doc.projects.find(p => p.id === id)).toBeFalsy();
    expect(applyPatch(d, { remove: { projects: [id] } }, ceo).doc.projects.find(p => p.id === id)).toBeFalsy();
  });
});

describe('meetings are private to the people in them', () => {
  const mk = () => ({ ...base(), meetings: [
    { id: 'm1', title: 'With Meera', datetime: '2026-12-30T10:00', attendees: ['Meera'] },
    { id: 'm2', title: 'Without her', datetime: '2026-12-30T11:00', attendees: ['Dev'] },
    { id: 'm3', title: 'Hers by creator', datetime: '2026-12-30T12:00', attendees: [], createdBy: mgr.email },
  ] });
  it('a manager sees only the meetings they are in or set up; the admin sees all', () => {
    expect(filterDoc(mk(), mgr).meetings.map(m => m.id)).toEqual(['m1', 'm3']);
    expect(filterDoc(mk(), admin).meetings.map(m => m.id)).toEqual(['m1', 'm2', 'm3']);
  });
  it('and cannot change or remove one they cannot see; a new meeting is theirs', () => {
    const r = applyPatch(mk(), { upsert: { meetings: [{ id: 'm2', title: 'Hijacked', attendees: ['Meera'] }, { id: 'mn', title: 'Mine', attendees: ['Dev'] }] }, remove: { meetings: ['m2'] } }, mgr);
    expect(r.doc.meetings.find(m => m.id === 'm2').title).toBe('Without her');
    expect(r.doc.meetings.find(m => m.id === 'mn').createdBy).toBe(mgr.email);
    expect(filterDoc(r.doc, mgr).meetings.map(m => m.id)).toContain('mn');
  });
});

describe('task seen / done trail (stamped by the server)', () => {
  const T0 = '2026-12-26T10:00:00.000Z', T1 = '2026-12-26T11:30:00.000Z', T2 = '2026-12-26T12:00:00.000Z';
  it('records when an assignee opens the task — real person, real time — and only once', () => {
    const d = base();
    const r = applyPatch(d, edit(d, c => { c.tasks[0].seen = [{ email: 'dev@x.com', name: 'FAKE', at: '2000-01-01T00:00:00Z' }]; }), dev, T0);
    expect(r.doc.tasks[0].seen).toEqual([{ email: 'dev@x.com', name: 'Dev', at: T0 }]);      // name and time come from the server
    const r2 = applyPatch(r.doc, edit(r.doc, c => { c.tasks[0].seen = [{ email: 'dev@x.com', name: 'Dev', at: T1 }]; c.tasks[0].priority = 'high'; }), dev, T1);
    expect(r2.doc.tasks[0].seen).toEqual([{ email: 'dev@x.com', name: 'Dev', at: T0 }]);     // the first time stays
  });
  it('does not let someone else, or a non-assignee, mark it seen for another person', () => {
    const d = base();
    const forged = applyPatch(d, edit(d, c => { c.tasks[0].seen = [{ email: 'meera@x.com', name: 'Meera', at: T0 }]; c.tasks[0].priority = 'high'; }), mgr, T0);
    expect(forged.doc.tasks[0].seen).toEqual([]);                                            // Meera is not on the task, so opening it is not "seen"
    const onBehalf = applyPatch(d, edit(d, c => { c.tasks[0].seen = [{ email: 'dev@x.com', name: 'Dev', at: T0 }]; c.tasks[0].priority = 'high'; }), mgr, T0);
    expect(onBehalf.doc.tasks[0].seen).toEqual([]);                                          // an admin/manager cannot mark it seen for Dev
    const viewAs = applyPatch(d, edit(d, c => { c.tasks[0].seen = [{ email: 'dev@x.com', name: 'Dev', at: T0 }]; }), { ...dev, viewAs: 'intern' }, T0);
    expect(viewAs.doc.tasks[0].seen).toEqual([]);
  });
  it('stamps who finished a task and exactly when, and keeps a done / reopened trail', () => {
    const d = base();
    const done = applyPatch(d, edit(d, c => { c.tasks[0].status = 'done'; c.tasks[0].doneBy = 'FAKE'; c.tasks[0].doneAt = '2000-01-01T00:00:00Z'; }), dev, T1);
    expect(done.doc.tasks[0]).toMatchObject({ status: 'done', doneAt: T1, doneBy: 'Dev', doneByEmail: 'dev@x.com' });
    const same = applyPatch(done.doc, edit(done.doc, c => { c.tasks[0].priority = 'high'; c.tasks[0].doneBy = 'FAKE'; }), dev, T2);
    expect(same.doc.tasks[0]).toMatchObject({ doneAt: T1, doneBy: 'Dev' });                  // later edits cannot rewrite it
    const re = applyPatch(same.doc, edit(same.doc, c => { c.tasks[0].status = 'open'; }), dev, T2);
    expect(re.doc.tasks[0]).toMatchObject({ doneAt: null, doneBy: null });
    expect(re.doc.tasks[0].history.map(h => h.action)).toEqual(['done', 'reopened']);
  });
  it('lets a person who can only read the task still record that they opened it', () => {
    const d = base(); d.tasks.push({ id: 't3', title: 'Read only', assignees: ['Inti'], status: 'open' });
    const ro = { ...intern, perms: { ...intern.perms, tasks: { ...intern.perms.tasks, edit: 'none' } } };
    const r = applyPatch(d, edit(d, c => { c.tasks[2].seen = [{ email: 'inti@x.com', name: 'Inti', at: T0 }]; }), ro, T0);
    expect(r.denied).toEqual([]);
    expect(r.doc.tasks[2].seen).toEqual([{ email: 'inti@x.com', name: 'Inti', at: T0 }]);
  });
});

describe('approvals & certificates (GeM / STQC / copyright follow-up tracker)', () => {
  const NOW = '2026-12-27T10:00:00.000Z';
  const gem = (over = {}) => ({ id: 'a1', title: 'GeM verification', kind: 'gem', owner: 'Dev', stage: 'prep', followups: [], ...over });
  const withOne = () => ({ ...base(), approvals: [applyPatch(base(), { upsert: { approvals: [gem()] } }, mgr, NOW).doc.approvals[0]] });

  it('a follow-up can be with several people; "owner" stays the first of them', () => {
    const r = applyPatch(base(), { upsert: { approvals: [gem({ followups: [{ id: 'f1', text: 'Call STQC', date: '2026-12-31', owners: ['Dev', ' Inti ', 'dev', ''] }, { id: 'f2', text: 'Old style', owner: 'Mina' }] })] } }, mgr, NOW);
    const f = r.doc.approvals[0].followups;
    expect(f[0].owners).toEqual(['Dev', 'Inti']); expect(f[0].owner).toBe('Dev');
    expect(f[1].owners).toEqual(['Mina']); expect(f[1].owner).toBe('Mina');
  });
  it('anybody on a follow-up can open the chain', () => {
    const a = { ...gem(), owner: 'Boss', followups: [{ id: 'f1', text: 'x', owners: ['Dev', 'Inti'] }] };
    expect(isMyApproval(a, { name: 'Inti', email: 'inti@x.com' })).toBe(true);
    expect(isMyApproval(a, { name: 'Nobody', email: 'n@x.com' })).toBe(false);
  });
  it('a new kind: new company', () => {
    expect(applyPatch(base(), { upsert: { approvals: [gem({ kind: 'company' })] } }, mgr, NOW).doc.approvals[0].kind).toBe('company');
  });
  it('a manager creates one; the server cleans it and stamps stage + creator', () => {
    const r = applyPatch(base(), { upsert: { approvals: [gem({ kind: 'weird', stage: 'nonsense', papers: [{ name: '  ' }, { id: 'p9', name: 'GST', state: 'bad', who: 'Inti', due: '2026-12-31' }] })] } }, mgr, NOW);
    const a = r.doc.approvals[0];
    expect(a.createdBy).toBe(mgr.email);
    expect(a.kind).toBe('other'); expect(a.stage).toBe('prep');
    // the old "documents needed" rows are follow-ups now: one per document, with its person and date
    expect(a.papers).toBeUndefined(); expect(a.followups).toEqual([{ id: 'fu_p9', text: 'Get GST', date: '2026-12-31', owner: 'Inti', owners: ['Inti'], done: false, doneAt: '', doneBy: '' }]);
    expect(a.stageAt).toBe(NOW);
    expect(r.events.some(e => e.entity === 'approval' && e.kind === 'created')).toBe(true);
  });

  it('developers and interns cannot create or delete them', () => {
    expect(applyPatch(base(), { upsert: { approvals: [gem()] } }, dev, NOW).doc.approvals).toEqual([]);
    const d = withOne();
    const r = applyPatch(d, { remove: { approvals: ['a1'] } }, dev, NOW);
    expect(r.doc.approvals).toHaveLength(1); expect(r.denied.length).toBe(1);
    expect(applyPatch(d, { remove: { approvals: ['a1'] } }, mgr, NOW).doc.approvals).toEqual([]);
  });

  it('a person only sees the approvals they are responsible for', () => {
    const d = withOne();
    expect(filterDoc(d, dev).approvals.map(x => x.id)).toEqual(['a1']);          // owner = Dev
    expect(filterDoc(d, intern).approvals).toEqual([]);
    expect(filterDoc(d, mgr).approvals).toHaveLength(1);
  });

  it('the owner can update the stage and follow-ups, but cannot hand the chain to someone else', () => {
    const d = withOne();
    const patch = edit(filterDoc(d, dev), c => { c.approvals[0].stage = 'submitted'; c.approvals[0].owner = 'Inti'; c.approvals[0].title = 'Hacked'; c.approvals[0].followups.push({ id: 'f1', text: 'Call the STQC lab', date: '2026-12-30', owner: 'Inti' }); });
    const r = applyPatch(d, patch, dev, NOW);
    const a = r.doc.approvals[0];
    expect(a.stage).toBe('submitted'); expect(a.owner).toBe('Dev'); expect(a.title).toBe('GeM verification');
    expect(a.followups).toHaveLength(1); expect(a.followups[0]).toMatchObject({ text: 'Call the STQC lab', owner: 'Inti', done: false });
    expect(a.history[0]).toMatchObject({ from: 'prep', to: 'submitted', by: dev.email });
    expect(r.events.map(e => e.kind)).toEqual(expect.arrayContaining(['status', 'next']));
  });

  it('follow-ups run in parallel, each with its own person; who ticked one done is stamped by the server', () => {
    const d = withOne();
    const r1 = applyPatch(d, edit(d, c => { c.approvals[0].followups.push({ id: 'f1', text: 'Call lab', date: '2026-12-30', owner: 'Inti' }, { id: 'f2', text: 'Chase GST', date: '2027-01-02', owner: '' }); }), mgr, NOW);
    expect(r1.doc.approvals[0].followups.map(f => f.owner)).toEqual(['Inti', '']);
    const r2 = applyPatch(r1.doc, edit(r1.doc, c => { c.approvals[0].followups[0].done = true; c.approvals[0].followups[0].doneBy = 'forged'; c.approvals[0].followups[0].doneAt = '2000-01-01'; }), mgr, '2026-12-28T10:00:00.000Z');
    const f = r2.doc.approvals[0].followups[0];
    expect(f.done).toBe(true); expect(f.doneAt).toBe('2026-12-28T10:00:00.000Z'); expect(f.doneBy).not.toBe('forged');
    expect(r2.events.some(e => e.entity === 'approval' && /follow-up done/.test(e.text || e.summary || JSON.stringify(e)))).toBe(true);
    const r3 = applyPatch(r2.doc, edit(r2.doc, c => { c.approvals[0].followups[0].done = false; }), mgr, NOW);
    expect(r3.doc.approvals[0].followups[0]).toMatchObject({ done: false, doneAt: '' });
  });

  it('a follow-up given to someone new adds them to People, whoever saves it', () => {
    const d = withOne();
    const r = applyPatch(d, edit(filterDoc(d, dev), c => { c.approvals[0].followups.push({ id: 'f1', text: 'Call lab', date: '2026-12-30', owner: 'Brand New Person' }); }), dev, NOW);
    expect(r.doc.approvals[0].followups[0].owner).toBe('Brand New Person');
    expect((r.doc.people || []).some(p => p.name === 'Brand New Person')).toBe(true);
  });

  it('someone who only has a follow-up in the chain sees (and can update) it; an unrelated person does not', () => {
    const d = { ...base(), approvals: [applyPatch(base(), { upsert: { approvals: [gem({ owner: '', followups: [{ id: 'f1', text: 'Call lab', owner: 'Inti', date: '2026-12-30' }] })] } }, mgr, NOW).doc.approvals[0]] };
    expect(filterDoc(d, intern).approvals.map(x => x.id)).toEqual(['a1']);
    expect(filterDoc(d, dev).approvals).toEqual([]);
  });

  it('an old item (one next follow-up + impediments) reads as follow-ups, and saving it keeps their ids', () => {
    const legacy = { id: 'a1', title: 'Old', kind: 'gem', owner: 'Dev', nextDate: '2026-12-30', nextAction: 'Call', blockers: [{ id: 'b1', text: 'Report', with: 'Lab', owner: 'Inti' }, { id: 'b2', text: 'Form', resolvedAt: '2026-12-01' }] };
    const d = { ...base(), approvals: [legacy] };
    const r = applyPatch(d, { upsert: { approvals: [{ ...legacy, stage: 'submitted' }] } }, mgr, NOW);
    const a = r.doc.approvals[0];
    expect(a.followups.map(f => f.id)).toEqual(['fu_a1_n', 'fu_b1', 'fu_b2']);
    expect(a.followups[1]).toMatchObject({ text: 'Report — with Lab', owner: 'Inti', done: false }); expect(a.followups[2].done).toBe(true);
    expect(a.nextDate).toBeUndefined(); expect(a.blockers).toBeUndefined();
  });

  it('somebody else’s approval is untouchable, and the stage trail cannot be forged', () => {
    const d = withOne();
    const forged = edit(d, c => { c.approvals[0].stage = 'done'; c.approvals[0].history = [{ at: 'x', from: 'prep', to: 'done' }]; c.approvals[0].stageAt = '2000-01-01T00:00:00Z'; });
    expect(applyPatch(d, forged, intern, NOW).denied.length).toBe(1);
    const a = applyPatch(d, forged, mgr, NOW).doc.approvals[0];
    expect(a.stageAt).toBe(NOW); expect(a.history).toHaveLength(1); expect(a.history[0].byName).toBe('Meera'); expect(a.doneAt).toBe(NOW);
  });

  it('follow-up log entries are stamped by the server and are never lost on a later edit', () => {
    const d = withOne();
    const r1 = applyPatch(d, edit(d, c => { c.approvals[0].comments = [{ id: 'c1', text: 'Called the office, file is with the section officer', by: 'fake@x.com' }]; }), mgr, NOW);
    const c = r1.doc.approvals[0].comments[0];
    expect(c.by).toBe(mgr.email); expect(c.at).toBe(NOW);
    const r2 = applyPatch(r1.doc, edit(r1.doc, x => { x.approvals[0].comments = []; x.approvals[0].nextDate = '2026-12-30'; }), mgr, NOW);
    expect(r2.doc.approvals[0].comments).toHaveLength(1);
  });
});
