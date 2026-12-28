import { describe, it, expect } from 'vitest';
import { formatINR, isValidISO, today, formatDueDate, slugify } from './format.js';
import {
  DEFAULT_PIPELINES, clonePipelines, normalizeProject, normalizeDoc, normalizeTask, normalizeMeeting,
  normalizePerson, dedupePeople, getHealth, syncPrimaryStep, firstOpenStep,
} from './model.js';

const P = clonePipelines(DEFAULT_PIPELINES);

describe('formatting', () => {
  it('formatINR', () => {
    expect(formatINR(0)).toBe('—');
    expect(formatINR(null)).toBe('—');
    expect(formatINR('abc')).toBe('—');
    expect(formatINR(500)).toBe('₹500');
    expect(formatINR(5500)).toBe('₹5.5K');
    expect(formatINR(550000)).toBe('₹5.50 L');
    expect(formatINR(12500000)).toBe('₹1.25 Cr');
  });
  it('dates', () => {
    expect(isValidISO('2026-01-15')).toBe(true);
    expect(isValidISO('15/01/2026')).toBe(false);
    expect(isValidISO('')).toBe(false);
    expect(isValidISO(today())).toBe(true);
    expect(formatDueDate('2020-01-01').status).toBe('overdue');
  });
  it('slugify', () => expect(slugify('Hardware Supply!')).toBe('hardware_supply'));
});

describe('normalizeProject', () => {
  it('drops garbage, keeps valid', () => {
    expect(normalizeProject(null, P)).toBeNull();
    expect(normalizeProject({ pipeline: 'xyz', name: 'x' }, P)).toBeNull();
    const n1 = normalizeProject({ pipeline: 'ai', name: '  Test  ', value: '55000', stages: { lead: { status: 'done', date: '2026-01-01' }, bogus: { status: 'done' } } }, P);
    expect(n1.name).toBe('Test');
    expect(n1.value).toBe(55000);
    expect(n1.stages.bogus).toBeUndefined();
    expect(n1.stages.lead).toBeTruthy();
    const n2 = normalizeProject({ pipeline: 'gem', name: '', value: -5, nextDue: 'bad' }, P);
    expect(n2.name).toBe('Untitled Project');
    expect(n2.value).toBe(0);
    expect(n2.nextDue).toBe('');
  });
  it('status defaults', () => {
    expect(normalizeProject({ pipeline: 'ai', name: 'x' }, P).status).toBe('pipeline');
    expect(normalizeProject({ pipeline: 'ai', name: 'x', status: 'completed' }, P).status).toBe('completed');
    expect(normalizeProject({ pipeline: 'ai', name: 'x', status: 'zzz' }, P).status).toBe('pipeline');
  });
  it('multi-firm value = sum, primary firm = first', () => {
    const pf = normalizeProject({ pipeline: 'ai', name: 'Fair', firms: [{ firm: 'Bhavin', value: 100000 }, { firm: 'B', value: '50000' }, { firm: '', value: 0 }] }, P);
    expect(pf.value).toBe(150000);
    expect(pf.firm).toBe('Bhavin');
    expect(pf.firms.length).toBe(2);
    const legacy = normalizeProject({ pipeline: 'ai', name: 'L', firm: 'Solo', value: 7000 }, P);
    expect(legacy.value).toBe(7000);
    expect(legacy.firm).toBe('Solo');
    expect(legacy.firms.length).toBe(0);
  });
  it('steps: legacy nextStep migration + sync', () => {
    const ps = normalizeProject({ pipeline: 'ai', name: 'S', nextStep: 'Call client', assignee: 'Aman ji', nextDue: '2026-12-20' }, P);
    expect(ps.steps.length).toBe(1);
    expect(ps.nextStep).toBe('Call client');
    ps.steps[0].done = true; syncPrimaryStep(ps);
    expect(ps.nextStep).toBe('');
    expect(firstOpenStep(ps)).toBeNull();
    const ps2 = normalizeProject({ pipeline: 'ai', name: 'S2', steps: [{ text: 'One', done: true }, { text: 'Two' }, { text: 'Three' }] }, P);
    expect(ps2.nextStep).toBe('Two');
  });
});

describe('getHealth', () => {
  it('detects missed steps', () => {
    const h = getHealth({ pipeline: 'ai', stages: { lead: { status: 'done', date: today() }, proposal: { status: 'done', date: today() } } }, P);
    expect(h.missedSet.has('meeting')).toBe(true);
    expect(h.isComplete).toBe(false);
  });
  it('complete + unknown pipeline', () => {
    const all = { pipeline: 'ai', stages: {} };
    P.ai.stages.forEach(s => { all.stages[s.id] = { status: 'done', date: today() }; });
    expect(getHealth(all, P).isComplete).toBe(true);
    expect(getHealth(all, P).progressPct).toBe(100);
    expect(getHealth({ pipeline: 'zzz' }, P).progressPct).toBe(0);
  });
});

describe('document', () => {
  it('wraps arrays and defaults', () => {
    const d1 = normalizeDoc([{ pipeline: 'ai', name: 'A' }]);
    expect(d1.projects.length).toBe(1);
    expect(Array.isArray(d1.tasks) && Array.isArray(d1.meetings)).toBe(true);
    const d2 = normalizeDoc({ tasks: [{ title: 'T', due: '2020-01-01' }], targets: { ai: 400000000, bad: -5 } });
    expect(d2.tasks[0].status).toBe('open');
    expect(d2.targets.ai).toBe(400000000);
    expect(d2.targets.bad).toBeUndefined();
  });
  it('custom pipelines survive; unknown-pipeline projects are dropped', () => {
    const d = normalizeDoc({ pipelines: { hw: { label: 'Hardware', stages: [{ id: 'a', label: 'A' }] } }, projects: [{ pipeline: 'hw', name: 'x' }, { pipeline: 'nope', name: 'y' }] });
    expect(d.pipelines.hw.label).toBe('Hardware');
    expect(d.projects.length).toBe(1);
  });
});

describe('tasks, meetings, people', () => {
  it('tasks', () => {
    expect(normalizeTask({ title: '' })).toBeNull();
    const t = normalizeTask({ title: 'x', assignee: 'Vipin ji' });
    expect(t.assignees).toEqual(['Vipin ji']);
    expect(t.priority).toBe('normal');
    const t3 = normalizeTask({ title: 'y', assignees: ['A', 'B', 'A'], priority: 'high', order: 5 });
    expect(t3.assignees.length).toBe(2);
    expect(t3.priority).toBe('high');
    expect(t3.order).toBe(5);
  });
  it('meetings', () => {
    const m = normalizeMeeting({ title: 'M', location: 'HQ', attendees: ['X', 'Y'] });
    expect(m.location).toBe('HQ');
    expect(m.attendees.length).toBe(2);
    const m2 = normalizeMeeting({ title: 'M2', done: true, completedAt: '2026-12-01' });
    expect(m2.done).toBe(true);
    expect(m2.completedAt).toBe('2026-12-01');
  });
  it('people', () => {
    expect(normalizePerson('Aman ji').name).toBe('Aman ji');
    expect(normalizePerson({ name: 'X', phone: '+91 98765-43210' }).phone).toBe('+919876543210');
    expect(dedupePeople(['Aman ji', { name: 'aman ji' }, { name: 'Vipin ji' }, { name: '' }]).length).toBe(2);
  });
});

describe('project target', () => {
  it('is kept as a positive whole number, otherwise 0', () => {
    expect(normalizeProject({ pipeline: 'ai', name: 'a', target: '2500000.4' }, P).target).toBe(2500000);
    expect(normalizeProject({ pipeline: 'ai', name: 'a', target: -5 }, P).target).toBe(0);
    expect(normalizeProject({ pipeline: 'ai', name: 'a' }, P).target).toBe(0);
  });
});

import { visiblePipelineKeys, can } from './perms.js';
import { workloadByOwner, upcomingMeetings, myDueItems, seesEverything, canSeeMoney } from './insights.js';
describe('dashboard insights', () => {
  const doc = {
    projects: [
      { id: 'p', name: 'P', assignee: 'Aman', status: 'pending' },
      { id: 'q', name: 'Q', assignee: 'Aman', status: 'completed' },
    ],
    tasks: [{ title: 't', assignees: ['Riya', 'Aman'], due: '2026-12-20', status: 'open' }, { title: 'late', assignees: ['Aman'], due: '2026-12-10', status: 'open' }, { title: 'x', assignees: [], status: 'open' }, { title: 'gone', assignees: ['Aman'], status: 'done', due: '2020-01-01' }],
    meetings: [{ title: 'old', datetime: '2026-12-01T10:00' }, { title: 'later', datetime: '2026-12-25T10:00' }, { title: 'soon', datetime: '2026-12-21T09:00' }, { title: 'done', datetime: '2026-12-22T09:00', done: true }],
  };
  it('counts overdue / this week / open per person, worst first, skipping finished work', () => {
    const w = workloadByOwner(doc, '2026-12-20');
    expect(w[0]).toMatchObject({ name: 'Aman', overdue: 1, week: 1, open: 2 });   // one late task, one due today
    expect(w.find(x => x.name === 'Riya')).toMatchObject({ overdue: 0, week: 1, open: 1 });
    expect(w.find(x => x.name === 'Unassigned').open).toBe(1);
  });
  it('lists upcoming meetings soonest first, dropping past and done ones', () => {
    expect(upcomingMeetings(doc, '2026-12-20').map(m => m.title)).toEqual(['soon', 'later']);
  });
  it('shows only what is due today or late for me', () => {
    expect(myDueItems(doc, 'aman', '2026-12-20').map(i => i.text)).toEqual(['late', 't']);
    expect(myDueItems(doc, '', '2026-12-20')).toEqual([]);
  });
  it('treats an unknown user as full access (local mode) and respects roles', () => {
    expect(seesEverything(null)).toBe(true); expect(canSeeMoney(null)).toBe(true);
    const dev = { perms: { projects: { view: 'own' }, tasks: { view: 'own' }, financials: false } };
    expect(seesEverything(dev)).toBe(false); expect(canSeeMoney(dev)).toBe(false);
  });
});

import { can, viewAllowed } from './perms.js';
describe('role rights in the UI', () => {
  const dev = { email: 'd@x.com', name: 'Dev', perms: { projects: { view: 'own', edit: 'own', create: false, delete: false }, tasks: { view: 'own', edit: 'own', create: true, delete: false }, financials: false, targets: 'none', meetings: 'view', people: 'view', pipelines: false, users: false, comment: true, logTime: true } };
  const mgr = { email: 'm@x.com', name: 'Meera', perms: { projects: { view: 'all', edit: 'all', create: true, delete: true }, tasks: { view: 'all', edit: 'all', create: true, delete: true }, financials: true, targets: 'edit', meetings: 'edit', people: 'edit', pipelines: false, users: false, comment: true, logTime: true } };
  it('no user known yet → everything allowed', () => {
    const c = can(null); expect(c.createProject && c.money && c.users).toBe(true); expect(c.editProject({})).toBe(true);
  });
  it('developer edits only their own work and cannot create or delete projects', () => {
    const c = can(dev);
    expect(c.editProject({ assignee: 'dev' })).toBe(true); expect(c.editProject({ assignee: 'Someone' })).toBe(false);
    expect(c.createProject).toBe(false); expect(c.deleteProject({ assignee: 'Dev' })).toBe(false);
    expect(c.createTask).toBe(true); expect(c.editTask({ assignees: ['Dev'] })).toBe(true); expect(c.deleteTask({ assignees: ['Dev'] })).toBe(false);
    expect(c.money).toBe(false);
  });
  it('only Admin and CEO can delete projects — a manager cannot, and cannot touch pipelines', () => {
    const c = can(mgr); expect(c.deleteProject({ assignee: 'x' })).toBe(false); expect(c.pipelines).toBe(false);
    const full = { perms: { projects: { view: 'all', edit: 'all', create: true, delete: true }, tasks: {}, financials: true }, role: 'ceo', name: 'C' };
    expect(can(full).deleteProject({})).toBe(true); expect(can({ ...full, role: 'admin' }).deleteProject({})).toBe(true);
    expect(can({ ...full, role: 'manager' }).deleteProject({})).toBe(false);      // even with “delete” switched on for the role
  });
  it('screens are gated by role', () => {
    expect(viewAllowed('team', dev)).toBe(false); expect(viewAllowed('people', dev)).toBe(true);
    expect(viewAllowed('team', null)).toBe(true);
  });
});

import { taskColumn, normalizeTask as nt, BOARD_COLUMNS } from './model.js';
describe('kanban columns', () => {
  it('a finished task is always in Done, otherwise its saved column (default To do)', () => {
    expect(taskColumn({ status: 'done', column: 'doing' })).toBe('done');
    expect(taskColumn({ status: 'open', column: 'hold' })).toBe('hold');
    expect(taskColumn({ status: 'open', column: 'review' })).toBe('hold');     // old Review lane is now On hold
    expect(taskColumn({ status: 'open', column: 'done' })).toBe('todo');       // reopened task
    expect(taskColumn({ status: 'open' })).toBe('todo');
    expect(BOARD_COLUMNS.map(c => c.id)).toEqual(['todo', 'doing', 'hold']);
  });
  it('keeps the column through normalisation and keeps server-stamped fields', () => {
    const t = nt({ title: 'x', column: 'doing', createdBy: 'a@x.com', comments: [{ id: 'c' }], timeLogs: [{ id: 'l' }] });
    expect(t).toMatchObject({ column: 'doing', status: 'open', createdBy: 'a@x.com' });
    expect(t.comments).toHaveLength(1); expect(t.timeLogs).toHaveLength(1);
    expect(nt({ title: 'y', status: 'done', column: 'todo' }).column).toBe('done');
  });
});

describe('pipelines shown to a person', () => {
  const doc = { pipelines: { ai: {}, gem: {}, chips: {} }, projects: [{ pipeline: 'gem' }] };
  it('everyone with all-projects access sees every pipeline; own-scope people only those with their projects', () => {
    expect(visiblePipelineKeys(doc, null)).toEqual(['ai', 'gem', 'chips']);
    expect(visiblePipelineKeys(doc, { perms: { projects: { view: 'all' } } })).toEqual(['ai', 'gem', 'chips']);
    expect(visiblePipelineKeys(doc, { perms: { projects: { view: 'own' } } })).toEqual(['gem']);
  });
});

describe('creating projects is closed to roles below developer', () => {
  const me = (role, create) => ({ role, perms: { projects: { view: 'own', edit: 'own', create, delete: false }, tasks: { view: 'own', edit: 'own', create: false, delete: false }, financials: false } });
  it('the UI hides it for an intern even if create is on; developer and up follow their settings', () => {
    expect(can(me('intern', true)).createProject).toBe(false);
    expect(can(me('developer', true)).createProject).toBe(true);
    expect(can(me('developer', false)).createProject).toBe(false);
    expect(can(me('manager', true)).createProject).toBe(true);
  });
});

describe('nearestTask', () => {
  const ts = [
    { id: '1', title: 'Follow-up for payment from senior DFM', status: 'todo' },
    { id: '2', title: 'Submit quotation', status: 'todo' },
    { id: '3', title: 'Collection of Payment', status: 'done' },
  ];
  it('finds the closest open task from a loose phrase', async () => {
    const { nearestTask } = await import('./model.js');
    expect(nearestTask(ts, 'payment follow up').id).toBe('1');
    expect(nearestTask(ts, 'quotation').id).toBe('2');
    expect(nearestTask(ts, 'collection of payment')).toBeNull();      // that one is done
    expect(nearestTask(ts, 'something unrelated')).toBeNull();
  });
});

describe('rankOf', () => {
  it('ranks interns below developers below managers', async () => {
    const { rankOf } = await import('./perms.js');
    expect(rankOf('intern')).toBeLessThan(rankOf('developer'));
    expect(rankOf('developer')).toBeLessThan(rankOf('manager'));
    expect(rankOf('manager')).toBeLessThan(rankOf('admin'));
  });
});

describe('addMissingPeople', () => {
  it('adds only people who are neither on the team nor already in People', async () => {
    const { addMissingPeople } = await import('./model.js');
    const d = { people: [{ id: 'p1', name: 'Known Person' }] };
    addMissingPeople(d, ['Known Person', 'known person', 'Teammate', 'Brand New', 'brand new'], ['Teammate']);
    expect(d.people.map(p => p.name)).toEqual(['Known Person', 'Brand New']);
  });
});

describe('normalizeDoc exact pipelines', () => {
  it('does not add the built-in pipelines back when the server already limited them', async () => {
    const { normalizeDoc } = await import('./model.js');
    expect(Object.keys(normalizeDoc({ pipelines: {} }, { exact: true }).pipelines)).toEqual([]);
    expect(Object.keys(normalizeDoc({ pipelines: {} }).pipelines).length).toBeGreaterThan(0);        // a brand-new ledger still starts with the defaults
    expect(Object.keys(normalizeDoc({}, { exact: true }).pipelines).length).toBeGreaterThan(0);       // …and so does one the server hasn't set up yet
  });
});

import { markDone, markOpen, isAssignee, seenOf, normalizeTask as nTask } from './model.js';
describe('task done / seen helpers', () => {
  it('markDone records who and when; markOpen clears it', () => {
    const t = { status: 'open', column: 'doing' };
    markDone(t, { name: 'Dev', email: 'dev@x.com' });
    expect(t).toMatchObject({ status: 'done', column: 'done', doneBy: 'Dev', doneByEmail: 'dev@x.com' });
    expect(new Date(t.doneAt).getTime()).toBeGreaterThan(0);
    markOpen(t);
    expect(t).toMatchObject({ status: 'open', doneAt: null, doneBy: null, completedAt: null });
  });
  it('knows who is on a task and when they opened it; keeps the trail through normalizeTask', () => {
    const t = nTask({ title: 'x', assignees: ['Dev'], seen: [{ email: 'dev@x.com', name: 'Dev', at: '2026-12-26T10:00:00Z' }, { bad: 1 }], doneBy: 'Dev', history: [{ action: 'done' }] });
    expect(isAssignee(t, { name: ' dev ' })).toBe(true); expect(isAssignee(t, { name: 'Other' })).toBe(false);
    expect(seenOf(t, 'DEV').at).toBe('2026-12-26T10:00:00Z'); expect(seenOf(t, 'Other')).toBeNull();
    expect(t.seen).toHaveLength(1); expect(t.doneBy).toBe('Dev'); expect(t.history).toHaveLength(1);
  });
});

describe('approvals (GeM / STQC / copyright tracker)', () => {
  it('normalizes loosely and keeps the doc list', async () => {
    const { normalizeApproval, normalizeDoc, approvalHealth, PAPER_TEMPLATES } = await import('./model.js');
    expect(normalizeApproval({ title: ' ' })).toBeNull();
    const a = normalizeApproval({ title: 'STQC', kind: 'nope', stage: 'zzz', papers: [{ id: 'p1', name: 'Form', state: 'x', who: 'Aman', due: '2027-01-03' }, { name: '' }], followups: [{ text: 'Call lab', date: '2026-12-30', owner: 'Aman' }, { text: '' }, { date: '2027-01-02' }] });
    expect(a.kind).toBe('other'); expect(a.stage).toBe('prep');
    // documents are follow-ups now ("Get Form", with the person and date it had)
    expect(a.papers).toBeUndefined();
    expect(a.followups).toHaveLength(3); expect(a.followups[2]).toMatchObject({ id: 'fu_p1', text: 'Get Form', owner: 'Aman', date: '2027-01-03', done: false }); expect(a.followups[0]).toMatchObject({ text: 'Call lab', owner: 'Aman', done: false }); expect(a.followups[1].text).toBe('Follow up');
    expect(normalizeDoc({ approvals: [{ title: 'A' }, { title: 'A', id: 'x' }, null] }).approvals).toHaveLength(2);
    expect(normalizeDoc({}).approvals).toEqual([]);
    expect(PAPER_TEMPLATES.gem.length).toBeGreaterThan(3);
  });
  it('flags what needs attention', async () => {
    const { normalizeApproval, approvalHealth } = await import('./model.js');
    const now = new Date('2026-12-27T09:00:00');
    const ok = approvalHealth(normalizeApproval({ title: 'x', followups: [{ text: 'a', date: '2026-12-30' }], papers: [{ name: 'p', state: 'have' }] }), now);
    expect(ok.attention).toBe(false); expect(ok.open).toHaveLength(1); expect(ok.next.date).toBe('2026-12-30');   // a paper we already "have" reads as a done follow-up
    // parallel follow-ups: one late is enough, a done one never counts, "next" is the nearest open dated one
    const mixed = approvalHealth(normalizeApproval({ title: 'x', followups: [{ text: 'late', date: '2026-12-20' }, { text: 'today', date: '2026-12-27' }, { text: 'later', date: '2027-02-01' }, { text: 'old', date: '2020-01-01', done: true }] }), now);
    expect(mixed.overdue).toHaveLength(1); expect(mixed.dueToday).toHaveLength(1); expect(mixed.attention).toBe(true); expect(mixed.next.text).toBe('late');
    const alldone = approvalHealth(normalizeApproval({ title: 'x', followups: [{ text: 'a', date: '2020-01-01', done: true }] }), now);
    expect(alldone.allDone).toBe(true); expect(alldone.attention).toBe(false);
    expect(approvalHealth(normalizeApproval({ title: 'x' }), now).noFollowUp).toBe(true);
    const finished = approvalHealth(normalizeApproval({ title: 'x', stage: 'done', followups: [{ text: 'a', date: '2020-01-01' }] }), now);
    expect(finished.active).toBe(false); expect(finished.attention).toBe(false);
  });
  it('turns the old single next follow-up and impediments into follow-ups (same ids as the server)', async () => {
    const { normalizeApproval } = await import('./model.js');
    const a = normalizeApproval({ id: 'ap9', title: 'x', nextDate: '2026-12-30', nextAction: 'Call', blockers: [{ id: 'b1', text: 'Report', with: 'Lab', owner: 'Aman' }, { id: 'b2', text: 'Form', resolvedAt: '2026-12-01' }] });
    expect(a.followups.map(f => f.id)).toEqual(['fu_ap9_n', 'fu_b1', 'fu_b2']);
    expect(a.followups[0]).toMatchObject({ text: 'Call', date: '2026-12-30' });
    expect(a.followups[1]).toMatchObject({ text: 'Report — with Lab', owner: 'Aman', done: false }); expect(a.followups[2].done).toBe(true);
    expect(a.nextDate).toBeUndefined(); expect(a.blockers).toBeUndefined();
  });
});

describe('nearestApproval (chatbot)', () => {
  it('finds the approval by a loose name, preferring open ones', async () => {
    const { normalizeApproval, nearestApproval } = await import('./model.js');
    const list = [normalizeApproval({ id: '1', title: 'GeM verification — Ledgeop', kind: 'gem' }), normalizeApproval({ id: '2', title: 'STQC certificate for Cerebro', kind: 'stqc' }), normalizeApproval({ id: '3', title: 'STQC old', kind: 'stqc', stage: 'done' })];
    expect(nearestApproval(list, 'stqc')?.id).toBe('2');
    expect(nearestApproval(list, 'gem verification')?.id).toBe('1');
    expect(nearestApproval(list, 'copyright filing')).toBeNull();
  });
});
