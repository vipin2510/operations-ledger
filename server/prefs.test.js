import { describe, it, expect, vi } from 'vitest';

vi.mock('./store.js', () => {
  const rows = {};
  return {
    readRow: async (id, fb) => (id in rows ? rows[id] : fb),
    writeRow: async (id, data) => { rows[id] = JSON.parse(JSON.stringify(data)); },
    withLock: (_id, fn) => Promise.resolve().then(fn),
  };
});
const { cleanPrefs, loadPrefs, savePrefs, rowId } = await import('./prefs.js');

describe('per-user preferences', () => {
  it('keeps each person’s row separate', async () => {
    await savePrefs('A@x.com', { dashView: 'list', shortcuts: [{ id: '1', combo: 'Alt+T', action: 'new_task' }] });
    await savePrefs('b@x.com', { taskView: 'list' });
    expect(await loadPrefs('a@x.com')).toEqual({ dashView: 'list', shortcuts: [{ id: '1', combo: 'Alt+T', action: 'new_task' }] });
    expect(await loadPrefs('b@x.com')).toEqual({ taskView: 'list' });
    expect(rowId('A@X.com')).toBe('prefs_a@x.com');
  });
  it('merges patches instead of overwriting everything', async () => {
    await savePrefs('c@x.com', { dashView: 'list' });
    await savePrefs('c@x.com', { taskView: 'list' });
    expect(await loadPrefs('c@x.com')).toEqual({ dashView: 'list', taskView: 'list' });
  });
  it('validates: bad views fall back, junk shortcuts and duplicate keys are dropped', () => {
    expect(cleanPrefs({ dashView: 'weird', taskView: 'x' })).toEqual({ dashView: 'grid', taskView: 'board' });
    const c = cleanPrefs({ shortcuts: [{ id: 'a', combo: 'Alt+T', action: 'new_task' }, { id: 'b', combo: 'Alt+T', action: 'go:board' }, { id: 'c', combo: '<script>', action: 'x' }, { combo: 'Alt+Q' }, null] });
    expect(c.shortcuts).toEqual([{ id: 'a', combo: 'Alt+T', action: 'new_task' }]);
    expect(cleanPrefs({ nothing: 1 })).toEqual({});
  });
});

describe('calendarTasks pref', () => {
  it('keeps only valid { taskId: date } pairs', async () => {
    const { cleanPrefs } = await import('./prefs.js');
    expect(cleanPrefs({ calendarTasks: { a: '2026-12-25', b: 'soon', '': '2026-12-25' } }).calendarTasks).toEqual({ a: '2026-12-25' });
    expect(cleanPrefs({ calendarTasks: ['x'] }).calendarTasks).toEqual({});
  });
});

describe('sidebar order', () => {
  it('keeps only known entries, drops duplicates, and never hides the dashboard', () => {
    expect(cleanPrefs({ nav: { order: ['team', 'nope', 'board', 'team'], hidden: ['report', 'dashboard', 'x'] } }).nav).toEqual({ order: ['team', 'board'], hidden: ['report'] });
    expect(cleanPrefs({ nav: 'junk' }).nav).toEqual({ order: [], hidden: [] });
  });
});
