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
