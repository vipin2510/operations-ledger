import { describe, it, expect } from 'vitest';
import { arrangeNav, NAV_DEFAULT } from './nav.js';
import { normalizeApproval, normalizeProject, sanitizePipelines, followupOwners } from './model.js';

describe('sidebar order', () => {
  const avail = ['dashboard', 'pipelines', 'board', 'people', 'report', 'team'];
  it('starts in the default order, only with what the person may see', () => {
    expect(arrangeNav(avail, null).order).toEqual(['dashboard', 'pipelines', 'board', 'people', 'report', 'team']);
  });
  it('follows the person’s own order; new entries land at the end; hidden ones go (never the dashboard)', () => {
    const r = arrangeNav(avail, { order: ['team', 'board', 'gone'], hidden: ['report', 'dashboard', 'nope'] });
    expect(r.order).toEqual(['team', 'board', 'dashboard', 'pipelines', 'people']);
    expect(r.all).toEqual(['team', 'board', 'dashboard', 'pipelines', 'people', 'report']);
    expect([...r.hidden]).toEqual(['report']);
  });
  it('knows every entry', () => { expect(NAV_DEFAULT).toContain('followups'); });
});

describe('follow-up with several people', () => {
  it('keeps the list and the first as "owner"; older single-owner data still reads', () => {
    const a = normalizeApproval({ title: 'T', followups: [{ id: 'a', text: 'x', owners: ['Ravi', 'ravi', ' Mina '] }, { id: 'b', text: 'y', owner: 'Kiran' }, { id: 'c', text: 'z' }] });
    expect(a.followups.map(f => f.owners)).toEqual([['Ravi', 'Mina'], ['Kiran'], []]);
    expect(a.followups[0].owner).toBe('Ravi');
    expect(followupOwners(a.followups[2], { owner: 'Boss' })).toEqual(['Boss']);
    expect(followupOwners(a.followups[0], { owner: 'Boss' })).toEqual(['Ravi', 'Mina']);
  });
  it('has a new-company kind with its own document list', () => {
    expect(normalizeApproval({ title: 'T', kind: 'company' }).kind).toBe('company');
  });
});

describe('tender on a project', () => {
  it('is kept (cleaned) on the project', () => {
    const pipes = sanitizePipelines({});
    const p = normalizeProject({ id: 'p', name: 'A', pipeline: 'gem', tender: { title: 'Laptops', criteria: [{ kind: 'turnover', short: 'Turnover ₹1 Cr+', text: 'x' }] } }, pipes);
    expect(p.tender.criteria[0].short).toBe('Turnover ₹1 Cr+');
    expect(normalizeProject({ id: 'q', name: 'B', pipeline: 'gem', tender: 'junk' }, pipes).tender).toBeUndefined();
  });
});
