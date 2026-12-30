import { describe, it, expect } from 'vitest';
import { arrangeNav, availableNav, NAV_DEFAULT } from './nav.js';
import { normalizeApproval, normalizeProject, sanitizePipelines, followupOwners } from './model.js';

describe('sidebar order', () => {
  const avail = ['dashboard', 'pipelines', 'board', 'people', 'report', 'settings'];
  it('starts in the default order, only with what the person may see', () => {
    expect(arrangeNav(avail).order).toEqual(['dashboard', 'pipelines', 'board', 'people', 'report', 'settings']);
  });
  it('is one fixed order: dashboard, pipelines, todo, follow-ups, meetings, people, report, settings', () => {
    expect(NAV_DEFAULT).toEqual(['dashboard', 'pipelines', 'board', 'followups', 'meetings', 'people', 'report', 'settings']);
  });
  it('knows every entry; People & Team and Settings replace the old separate ones', () => { expect(NAV_DEFAULT).toContain('followups'); expect(NAV_DEFAULT).not.toContain('team'); expect(NAV_DEFAULT).not.toContain('connectors'); });
  it('only offers what the person may use', () => {
    const doc = { approvals: [] };
    expect(availableNav({ meetings: 'none', people: 'none', users: false, manageApprovals: false }, doc)).toEqual(['dashboard', 'pipelines', 'board', 'report', 'settings']);
    expect(availableNav({ meetings: 'edit', people: 'none', users: true, manageApprovals: true }, doc)).toEqual(['dashboard', 'pipelines', 'board', 'meetings', 'people', 'followups', 'report', 'settings']);
  });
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

import { formatDueDate, countdownText, toLocalISO } from './format.js';
import { tenderLimit, clampToTender } from './model.js';
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return toLocalISO(d); };
describe('countdown words', () => {
  it('always says how many days are left or overdue', () => {
    expect(formatDueDate(inDays(3)).text).toBe('3 days left');
    expect(formatDueDate(inDays(2)).text).toBe('2 days left');
    expect(formatDueDate(inDays(1)).text).toBe('1 day left');
    expect(formatDueDate(inDays(0)).text).toBe('Due today');
    expect(formatDueDate(inDays(-3)).text).toBe('3 days overdue');
    expect(formatDueDate(inDays(-5)).text).toBe('5 days overdue');
    expect(formatDueDate(inDays(-1)).text).toBe('1 day overdue');
    expect(formatDueDate(inDays(40)).text).toBe('40 days left');
    expect(countdownText(null)).toBe('');
  });
});
describe('tender deadline: 2 days before it closes', () => {
  const proj = days => ({ tender: { closing: inDays(days) } });
  it('is the closing date minus 2 days; none without a tender date', () => {
    expect(tenderLimit(proj(10))).toBe(inDays(8)); expect(tenderLimit({})).toBe(''); expect(tenderLimit(null)).toBe('');
  });
  it('pulls a later or missing date back to the limit, leaves earlier ones alone', () => {
    expect(clampToTender(proj(10), inDays(10))).toEqual({ date: inDays(8), moved: true, limit: inDays(8) });
    expect(clampToTender(proj(10), '').date).toBe(inDays(8));
    expect(clampToTender(proj(10), '', false)).toMatchObject({ date: '', moved: false });
    expect(clampToTender(proj(10), inDays(5))).toMatchObject({ date: inDays(5), moved: false });
  });
  it('does nothing when the limit has already passed or there is no tender', () => {
    expect(clampToTender(proj(1), inDays(1))).toMatchObject({ date: inDays(1), moved: false });
    expect(clampToTender({}, inDays(3))).toMatchObject({ date: inDays(3), moved: false });
  });
});

import { normalizeMeeting } from './model.js';
describe('meeting about a project', () => {
  it('keeps the project it is about', () => {
    expect(normalizeMeeting({ title: 'Review', projectId: 'p1' }).projectId).toBe('p1');
    expect(normalizeMeeting({ title: 'Review' }).projectId).toBe('');
  });
});

import { asMe, asMeList } from './format.js';
describe('"Myself" for your own name', () => {
  it('shows only the signed-in person’s own name as Myself', () => {
    const me = { name: 'Shubham Goyal' };
    expect(asMe('shubham goyal', me)).toBe('Myself'); expect(asMe('Ravi', me)).toBe('Ravi');
    expect(asMeList(['Ravi', 'Shubham Goyal'], me)).toEqual(['Ravi', 'Myself']);
    expect(asMe('Ravi', null)).toBe('Ravi'); expect(asMeList(undefined, me)).toEqual([]);
  });
});

import { normalizeTask } from './model.js';
import { typedPhone, phoneInput, toPhone, showPhone } from '../components/PhoneField.jsx';
describe('visits and groups', () => {
  it('a meeting is a meet unless it is a visit; the group name is trimmed', () => {
    expect(normalizeMeeting({ title: 'A' }).kind).toBe('meet');
    const v = normalizeMeeting({ title: 'Delhi', kind: 'visit', group: '  DFO for RAG ', attendees: ['X', 'Z'] });
    expect(v).toMatchObject({ kind: 'visit', group: 'DFO for RAG', attendees: ['X', 'Z'] });
  });
  it('a follow-up todo remembers it belongs to a meet / visit group', () => {
    expect(normalizeTask({ title: 'Send demo', mkind: 'visit', mgroup: 'Delhi trip' })).toMatchObject({ mkind: 'visit', mgroup: 'Delhi trip' });
    expect(normalizeTask({ title: 'x', mkind: 'bogus' }).mkind).toBeUndefined();
  });
});
describe('phone numbers: typed as they are, no forced country code', () => {
  it('tidies what is typed, takes 10 digits as Indian and keeps foreign numbers as they are', () => {
    expect(typedPhone('98765 43210')).toBe('9876543210'); expect(typedPhone('+971 50-123 4567')).toBe('+971501234567'); expect(typedPhone('(098) 76')).toBe('09876');
    expect(toPhone('98765 43210')).toBe('+919876543210'); expect(toPhone('+91 98765-43210')).toBe('+919876543210'); expect(toPhone('09876543210')).toBe('+919876543210');
    expect(toPhone('+14155550123')).toBe('+14155550123'); expect(toPhone('')).toBe(''); expect(toPhone('98765')).toBeNull();
    expect(phoneInput('+919876543210')).toBe('9876543210'); expect(phoneInput('+14155550123')).toBe('+14155550123'); expect(phoneInput('')).toBe('');
    expect(showPhone('+919876543210')).toBe('+91 98765 43210');
  });
});

import { typeLabel, mustHaves, benchmarkRows, pdfLinks, emdOf } from './tenderSheet.js';
describe('tender review sheet rows', () => {
  const t = { category: 'ai', pdfUrl: 'https://bidplus.gem.gov.in/a.pdf', links: [{ label: 'Scope', url: 'https://bidplus.gem.gov.in/b.pdf' }, { label: 'dup', url: 'https://bidplus.gem.gov.in/a.pdf' }],
    brief: { mustHave: ['ISO 9001'], benchmarks: [{ label: 'Turnover', value: '50 L' }], keyFacts: [{ label: 'EMD Amount', value: '₹1,000' }] } };
  it('shows the type, must-haves, benchmarks, EMD and links once', () => {
    expect(typeLabel(t)).toBe('AI'); expect(typeLabel({})).toBe('—');
    expect(mustHaves(t)).toEqual(['ISO 9001']); expect(benchmarkRows(t)).toEqual([{ label: 'Turnover', value: '50 L' }]); expect(emdOf(t)).toBe('₹1,000');
    expect(pdfLinks(t).map(l => l.url)).toEqual(['https://bidplus.gem.gov.in/a.pdf', 'https://bidplus.gem.gov.in/b.pdf']);
  });
  it('falls back to the criteria badges when the brief has no lists', () => {
    const o = { criteria: [{ kind: 'turnover', short: 'Turnover 50 L', mandatory: true }, { kind: 'certification', short: 'ISO', mandatory: true }] };
    expect(mustHaves(o)).toEqual(['Turnover 50 L', 'ISO']); expect(benchmarkRows(o)).toEqual([{ label: 'Turnover 50 L', value: '' }]);
  });
});

import { valueOf } from './tenderSheet.js';
import { describe as d2, it as i2, expect as e2 } from 'vitest';
d2('valueOf', () => {
  i2('uses the sent figure, else a value fact, else nothing', () => {
    e2(valueOf({ estimatedValue: 500000 })).toEqual({ amount: 500000, text: '' });
    e2(valueOf({ brief: { keyFacts: [{ label: 'EMD Amount', value: '₹84,000' }, { label: 'Total Estimated Value', value: '₹11,37,000/-' }] } })).toEqual({ amount: 1137000, text: '' });
    e2(valueOf({ brief: { keyFacts: [{ label: 'Contract value', value: 'As per BoQ, about 1.2 Cr' }] } }).text).toMatch(/BoQ/);
    e2(valueOf({ brief: { keyFacts: [{ label: 'EMD Amount', value: '₹84,000' }] } })).toEqual({ amount: 0, text: '' });
  });
});
