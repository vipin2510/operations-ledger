import { describe, it, expect } from 'vitest';
import { dueMatches, filterTasks } from './cardFilters.js';

describe('dashboard card filters', () => {
  const T = '2026-12-30';
  it('matches overdue, due today and this week', () => {
    expect(dueMatches('overdue', '2026-12-29', T)).toBe(true); expect(dueMatches('overdue', T, T)).toBe(false);
    expect(dueMatches('today', T, T)).toBe(true); expect(dueMatches('today', '2026-12-31', T)).toBe(false);
    expect(dueMatches('week', '2027-01-06', T)).toBe(true); expect(dueMatches('week', '2027-01-07', T)).toBe(false); expect(dueMatches('week', '2026-12-29', T)).toBe(false);
    expect(dueMatches('today', '', T)).toBe(false); expect(dueMatches('all', '', T)).toBe(true);
  });
  it('tasks: latest = newest added first; the others only filter', () => {
    const rows = [{ t: { id: 'a', due: '2026-12-29', createdAt: '2026-12-01', order: 1 } }, { t: { id: 'b', due: T, createdAt: '2026-12-20', order: 2 } }, { t: { id: 'c', due: '', createdAt: '2026-12-25', order: 3 } }];
    expect(filterTasks(rows, 'latest', T).map(r => r.t.id)).toEqual(['c', 'b', 'a']);
    expect(filterTasks(rows, 'overdue', T).map(r => r.t.id)).toEqual(['a']);
    expect(filterTasks(rows, 'today', T).map(r => r.t.id)).toEqual(['b']);
    expect(filterTasks(rows, 'all', T)).toHaveLength(3);
  });
});
