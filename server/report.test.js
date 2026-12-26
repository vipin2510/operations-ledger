import { describe, it, expect } from 'vitest';
import { subordinatesOf, wouldCycle, localDate, scopeTree, buildReport } from './report.js';

const users = [
  { email: 'ceo@x.com', name: 'Ceo', role: 'admin' },
  { email: 'mgr@x.com', name: 'Mgr', role: 'manager', reportsTo: 'ceo@x.com' },
  { email: 'dev@x.com', name: 'Dev', role: 'developer', reportsTo: 'mgr@x.com' },
  { email: 'int@x.com', name: 'Int', role: 'intern', reportsTo: 'dev@x.com' },
  { email: 'oth@x.com', name: 'Other', role: 'manager', reportsTo: 'ceo@x.com' },
  { email: 'gone@x.com', name: 'Gone', role: 'intern', reportsTo: 'mgr@x.com', active: false },
];
const doc = {
  activity: [
    { id: '1', at: '2026-12-20T05:00:00Z', by: 'int@x.com', kind: 'done', entity: 'task', entityName: 'T1', text: 'completed' },
    { id: '2', at: '2026-12-20T06:00:00Z', by: 'dev@x.com', kind: 'status', entity: 'project', entityName: 'P1', text: 'set status to done' },
    { id: '3', at: '2026-12-20T07:00:00Z', by: 'oth@x.com', kind: 'status', entity: 'project', entityName: 'P2', text: 'x' },
    { id: '4', at: '2026-12-19T05:00:00Z', by: 'dev@x.com', kind: 'status', entity: 'project', entityName: 'P1', text: 'yesterday' },
  ],
  projects: [{ id: 'p', name: 'P1', timeLogs: [{ id: 'l', by: 'dev@x.com', hours: 3, date: '2026-12-20' }] }], tasks: [],
};

describe('hierarchy', () => {
  it('collects everyone below, through any depth, ignoring inactive users', () => {
    expect([...subordinatesOf(users, 'mgr@x.com')].sort()).toEqual(['dev@x.com', 'int@x.com']);
    expect([...subordinatesOf(users, 'int@x.com')]).toEqual([]);
  });
  it('detects reporting loops', () => {
    expect(wouldCycle(users, 'ceo@x.com', 'int@x.com')).toBe(true);
    expect(wouldCycle(users, 'dev@x.com', 'dev@x.com')).toBe(true);
    expect(wouldCycle(users, 'oth@x.com', 'mgr@x.com')).toBe(false);
  });
  it('a person sees themselves and their line, not peers or bosses', () => {
    expect(scopeTree(users, users[1], false).map(r => r.user.name + r.depth)).toEqual(['Mgr0', 'Dev1', 'Int2']);
    expect(scopeTree(users, users[3], false).map(r => r.user.name)).toEqual(['Int']);
  });
  it('admins see the whole organisation in tree order', () => {
    expect(scopeTree(users, users[0], true).map(r => r.user.name + r.depth)).toEqual(['Ceo0', 'Mgr1'.replace('1', '1'), 'Dev2', 'Int3', 'Other1'].map(x => x));
  });
});

describe('report', () => {
  it('uses the viewer’s local day (IST evening belongs to that IST date)', () => {
    expect(localDate('2026-12-19T20:00:00Z', -330)).toBe('2026-12-20');
    expect(localDate('2026-12-19T20:00:00Z', 0)).toBe('2026-12-19');
  });
  it('manager sees own line with a roll-up of the team; peers stay hidden', () => {
    const r = buildReport({ users, doc, notes: [] }, { email: 'mgr@x.com', name: 'Mgr' }, '2026-12-20', 0, false);
    expect(r.people.map(p => p.name)).toEqual(['Mgr', 'Dev', 'Int']);
    const mgr = r.people[0], dev = r.people[1];
    expect(mgr.events).toHaveLength(0);
    expect(mgr.rollup).toMatchObject({ actions: 2, hours: 3, done: 1, reported: 2 });
    expect(dev.events.map(e => e.text)).toEqual(['set status to done']);   // yesterday’s item excluded
    expect(dev.hours).toBe(3);
    expect(r.people.find(p => p.name === 'Other')).toBeUndefined();
  });
  it('an intern sees only their own work', () => {
    const r = buildReport({ users, doc, notes: [] }, { email: 'int@x.com', name: 'Int' }, '2026-12-20', 0, false);
    expect(r.people).toHaveLength(1); expect(r.people[0].done).toBe(1);
  });
  it('includes the viewer even when not in the users list, and lists their entries in time order', () => {
    const notes = [{ id: 'b', email: 'local@dev', date: '2026-12-20', text: 'second', at: '2026-12-20T09:00:00Z' }, { id: 'a', email: 'local@dev', date: '2026-12-20', text: 'first', at: '2026-12-20T08:00:00Z' }, { id: 'c', email: 'local@dev', date: '2026-12-19', text: 'old', at: '2026-12-19T08:00:00Z' }];
    const r = buildReport({ users: [], doc, notes }, { email: 'local@dev', name: 'Local admin' }, '2026-12-20', 0, true);
    expect(r.people[0].name).toBe('Local admin');
    expect(r.people[0].entries.map(e => e.text)).toEqual(['first', 'second']);
  });
});

describe('tasks finished that day, per person (from the tasks, not the capped activity log)', () => {
  const tdoc = { ...doc, tasks: [
    { id: 'a', title: 'Call DRM', status: 'done', assignees: ['Dev'], doneAt: '2026-12-20T09:00:00Z', doneBy: 'Dev', doneByEmail: 'dev@x.com', delayReason: 'tender slipped' },
    { id: 'b', title: 'Old task', status: 'done', assignees: ['Int'], completedAt: '2026-12-20' },        // finished before the server recorded who/when
    { id: 'c', title: 'Other day', status: 'done', assignees: ['Dev'], doneAt: '2026-12-19T09:00:00Z', doneBy: 'Dev', doneByEmail: 'dev@x.com' },
    { id: 'd', title: 'Still open', status: 'open', assignees: ['Dev'] },
  ] };
  const rep = buildReport({ users, doc: tdoc, notes: [] }, { email: 'ceo@x.com' }, '2026-12-20', 0, true);
  const get = e => rep.people.find(p => p.email === e);
  it('lists each finished task under the person who finished it, with the exact time and delay reason', () => {
    expect(get('dev@x.com').doneTasks).toEqual([{ id: 'a', title: 'Call DRM', at: '2026-12-20T09:00:00Z', delayReason: 'tender slipped' }]);
    expect(get('dev@x.com').done).toBe(1);
  });
  it('falls back to the assignee for older tasks, and ignores other days and open tasks', () => {
    expect(get('int@x.com').doneTasks.map(t => t.title)).toEqual(['Old task']);
    expect(get('mgr@x.com').doneTasks).toEqual([]);
    expect(get('int@x.com').events.filter(e => e.kind === 'done')).toEqual([]);      // not listed twice (once as a task, once as a log line)
  });
});
