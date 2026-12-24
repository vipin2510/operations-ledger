import { describe, it, expect } from 'vitest';
import { eventToCombo, comboProblem } from './shortcuts.js';

const ev = o => ({ key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });

describe('shortcuts', () => {
  it('turns key events into a stable combo (physical letter, fixed modifier order)', () => {
    expect(eventToCombo(ev({ key: 't', code: 'KeyT', altKey: true }))).toBe('Alt+T');
    expect(eventToCombo(ev({ key: '†', code: 'KeyT', altKey: true }))).toBe('Alt+T');          // Mac Option+T
    expect(eventToCombo(ev({ key: 'k', code: 'KeyK', shiftKey: true, ctrlKey: true }))).toBe('Ctrl+Shift+K');
    expect(eventToCombo(ev({ key: 'Alt', altKey: true }))).toBeNull();                          // only a modifier so far
    expect(eventToCombo(ev({ key: '1', code: 'Digit1', altKey: true }))).toBe('Alt+1');
  });
  it('rejects combos that would hijack typing or the browser', () => {
    expect(comboProblem('T')).toMatch(/Ctrl, Alt/);
    expect(comboProblem('Shift+T')).toMatch(/Ctrl, Alt/);
    expect(comboProblem('Ctrl+T')).toMatch(/reserved/);
    expect(comboProblem('Alt+T')).toBe('');
    expect(comboProblem('F2')).toBe('');
    expect(comboProblem('')).toMatch(/Press/);
  });
});
