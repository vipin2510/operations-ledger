// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { slug, LEVEL_HELP } from './AccessPanel.jsx';

describe('roles & access panel helpers', () => {
  it('turns a role name into a safe key', () => {
    expect(slug('CA Head')).toBe('ca_head');
    expect(slug('  Tender / Clerk!! ')).toBe('tender_clerk');
    expect(slug('123 only')).toBe('only');
    expect(slug('x'.repeat(40)).length).toBe(24);
  });
  it('explains the four levels a new role can take', () => {
    expect(Object.keys(LEVEL_HELP)).toEqual(['1', '2', '3', '4']);
  });
});
