import { describe, it, expect } from 'vitest';
import { newAssignments, todayIST } from './assignCalendar.js';

const NOW = new Date('2026-12-22T20:00:00Z');                      // 01:30 on the 23rd in India
describe('allotting work puts it on the junior’s calendar', () => {
  it('a new task assignee gets an all-day event on the due date, with who assigned it', () => {
    const ev = newAssignments({ tasks: [] }, { tasks: [{ id: 't', title: 'Send quote', assignees: ['Dev', 'Boss'], due: '2026-12-30', priority: 'high' }] }, 'Boss', NOW);
    expect(ev).toHaveLength(1);                                    // the assigner is never added to their own calendar
    expect(ev[0]).toMatchObject({ summary: 'Task: Send quote', allDay: true, date: '2026-12-30', people: ['Dev'] });
    expect(ev[0].description).toContain('Assigned by Boss'); expect(ev[0].description).toContain('Priority: high');
  });
  it('no due date → today (India time); finished tasks and unchanged assignees make nothing', () => {
    expect(todayIST(NOW)).toBe('2026-12-23');
    const t = { id: 't', title: 'x', assignees: ['Dev'] };
    expect(newAssignments({ tasks: [] }, { tasks: [t] }, 'Boss', NOW)[0].date).toBe('2026-12-23');
    expect(newAssignments({ tasks: [t] }, { tasks: [{ ...t, title: 'renamed' }] }, 'Boss', NOW)).toEqual([]);
    expect(newAssignments({ tasks: [] }, { tasks: [{ ...t, status: 'done' }] }, 'Boss', NOW)).toEqual([]);
  });
  it('a project owner or new team member gets the project; only the newly added ones', () => {
    const before = { projects: [{ id: 'p', name: 'Forest', assignee: 'Dev', members: ['Dev'], steps: [] }] };
    const after = { projects: [{ id: 'p', name: 'Forest', client: 'CG', assignee: 'Dev', members: ['Dev', 'Dee'], nextDue: '2027-01-05', steps: [] }] };
    const ev = newAssignments(before, after, 'Boss', NOW);
    expect(ev.map(e => e.people[0])).toEqual(['Dee']);
    expect(ev[0]).toMatchObject({ summary: 'Project: Forest', date: '2027-01-05' }); expect(ev[0].description).toContain('Client: CG');
  });
  it('a step assigned to someone with a due date makes an event; without a due date, or unchanged, nothing', () => {
    const base = { id: 'p', name: 'Forest', assignee: 'Boss', members: [], steps: [] };
    const step = { id: 's', text: 'Call DRM', assignee: 'Dee', due: '2027-01-02', done: false };
    expect(newAssignments({ projects: [base] }, { projects: [{ ...base, steps: [step] }] }, 'Boss', NOW)[0]).toMatchObject({ summary: 'Step: Call DRM', date: '2027-01-02', people: ['Dee'] });
    expect(newAssignments({ projects: [base] }, { projects: [{ ...base, steps: [{ ...step, due: '' }] }] }, 'Boss', NOW)).toEqual([]);
    expect(newAssignments({ projects: [{ ...base, steps: [step] }] }, { projects: [{ ...base, steps: [{ ...step, text: 'edited' }] }] }, 'Boss', NOW)).toEqual([]);
  });
});

describe('follow-up chain reminders', () => {
  const fu = (over = {}) => ({ id: 'f1', text: 'Call lab', date: '2026-12-30', owner: '', done: false, ...over });
  const ap = (over = {}) => ({ id: 'a1', title: 'STQC certificate', owner: 'Dev', stage: 'prep', authority: 'STQC', followups: [fu()], ...over });
  it('each dated follow-up goes to its own person (else the chain owner), never to the sender', () => {
    const ev = newAssignments({ approvals: [] }, { approvals: [ap({ followups: [fu(), fu({ id: 'f2', text: 'Chase GST', owner: 'Eve', date: '2027-01-02' }), fu({ id: 'f3', owner: 'Boss' })] })] }, 'Boss', NOW);
    expect(ev.map(e => [e.people[0], e.date])).toEqual([['Dev', '2026-12-30'], ['Eve', '2027-01-02']]);
    expect(ev[0]).toMatchObject({ summary: 'Follow-up: Call lab — STQC certificate', allDay: true });
    expect(ev[0].description).toContain('STQC certificate');
  });
  it('a chain without any owner still reminds the person a follow-up is with; one with nobody reminds nobody', () => {
    expect(newAssignments({ approvals: [] }, { approvals: [ap({ owner: '', followups: [fu({ owner: 'Eve' })] })] }, 'Boss', NOW).map(e => e.people[0])).toEqual(['Eve']);
    expect(newAssignments({ approvals: [] }, { approvals: [ap({ owner: '' })] }, 'Boss', NOW)).toEqual([]);
  });
  it('unchanged adds nothing; a new follow-up, a moved date or a new person reminds again; done, undated and finished never', () => {
    const a = ap();
    expect(newAssignments({ approvals: [a] }, { approvals: [{ ...a, stage: 'submitted' }] }, 'Boss', NOW)).toEqual([]);
    expect(newAssignments({ approvals: [a] }, { approvals: [{ ...a, followups: [fu({ date: '2027-01-05' })] }] }, 'Boss', NOW).map(e => e.date)).toEqual(['2027-01-05']);
    expect(newAssignments({ approvals: [a] }, { approvals: [{ ...a, followups: [fu({ owner: 'Eve' })] }] }, 'Boss', NOW).map(e => e.people[0])).toEqual(['Eve']);
    expect(newAssignments({ approvals: [a] }, { approvals: [{ ...a, followups: [fu(), fu({ id: 'f2', date: '2027-01-09' })] }] }, 'Boss', NOW).map(e => e.date)).toEqual(['2027-01-09']);
    expect(newAssignments({ approvals: [] }, { approvals: [ap({ followups: [fu({ done: true }), fu({ id: 'f2', date: '' })] })] }, 'Boss', NOW)).toEqual([]);
    expect(newAssignments({ approvals: [] }, { approvals: [ap({ stage: 'done' })] }, 'Boss', NOW)).toEqual([]);
  });
  it('a date that is already past lands on today', () => {
    expect(newAssignments({ approvals: [] }, { approvals: [ap({ followups: [fu({ date: '2020-01-01' })] })] }, 'Boss', NOW)[0].date).toBe(todayIST(NOW));
  });
  it('old "documents needed" rows become dated follow-ups without reminding anyone twice, and still remind when they are new', () => {
    const legacy = { id: 'a1', title: 'GeM', owner: 'Dev', stage: 'prep', papers: [{ id: 'p1', name: 'PAN card', state: 'needed', who: 'Eve', due: '2026-12-30' }, { id: 'p2', name: 'GST', state: 'have' }] };
    const migrated = { id: 'a1', title: 'GeM', owner: 'Dev', stage: 'prep', followups: [{ id: 'fu_p1', text: 'Get PAN card', date: '2026-12-30', owner: 'Eve', done: false }, { id: 'fu_p2', text: 'Get GST', date: '', owner: '', done: true }] };
    expect(newAssignments({ approvals: [legacy] }, { approvals: [migrated] }, 'Boss', NOW)).toEqual([]);
    expect(newAssignments({ approvals: [] }, { approvals: [migrated] }, 'Boss', NOW).map(e => [e.people[0], e.summary])).toEqual([['Eve', 'Follow-up: Get PAN card — GeM']]);
  });
  it('an old item saved again as follow-ups does not remind anyone twice', () => {
    const legacy = { id: 'a1', title: 'STQC certificate', owner: 'Dev', stage: 'prep', nextDate: '2026-12-30', nextAction: 'Call lab' };
    const migrated = { ...legacy, nextDate: undefined, nextAction: undefined, followups: [{ id: 'fu_a1_n', text: 'Call lab', date: '2026-12-30', owner: '', done: false }] };
    expect(newAssignments({ approvals: [legacy] }, { approvals: [migrated] }, 'Boss', NOW)).toEqual([]);
  });
});
