import { describe, it, expect } from 'vitest';
import { DEFAULT_ROLES, applyPatch, filterDoc, cleanRoles, cleanPerms } from './access.js';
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
  it('developer can create a task (owned by them); intern cannot', () => {
    const d = base();
    const t = { id: 'tn', title: 'New', assignees: ['Dev'] };
    expect(applyPatch(d, { upsert: { tasks: [t] } }, dev).doc.tasks.find(x => x.id === 'tn').createdBy).toBe(dev.email);
    expect(applyPatch(d, { upsert: { tasks: [t] } }, intern).denied).toHaveLength(1);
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
