import { describe, it, expect, vi, beforeEach } from 'vitest';

let USER = { email: 'm@x.com', name: 'Mina', perms: { projects: { edit: 'all', create: true }, people: 'edit' } };
vi.mock('./gate.js', () => ({ requireGate: async req => { req.user = USER; return true; } }));
let LLM = null; const calls = [];
vi.mock('./routes/voice.js', () => ({ callLLM: async (...a) => { calls.push(a); return LLM; } }));
const { default: tender } = await import('./routes/tender.js');
const { default: docs, cleanRequirements } = await import('./routes/approvalDocs.js');
const { cleanTender } = await import('../shared/tender.js');
const { applyPatch } = await import('./access.js');

const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
beforeEach(() => { calls.length = 0; USER = { email: 'm@x.com', name: 'Mina', perms: { projects: { edit: 'all', create: true }, people: 'edit' } }; });

describe('tender analysis', () => {
  it('reads a PDF and returns cleaned criteria, items and documents', async () => {
    LLM = { title: 'Laptops', bidNo: 'GEM/2026/B/1', criteria: [{ kind: 'turnover', short: 'Turnover ₹1 Cr+', text: 'Average annual turnover of at least ₹1 Crore in last 3 years' }, { kind: 'bogus', short: '', text: 'Company must be 10 years old' }, { kind: 'x' }],
      items: [{ name: 'Laptop', quantity: '20' }, { name: '' }], documents: ['PAN', '  ', 'GST'], closing: 'soon', dates: [{ label: 'Bid end', date: '2027-01-10' }], fees: [{ label: 'EMD', value: '₹50,000' }] };
    const r = res(); await tender({ method: 'POST', body: { name: 'bid.pdf', mime: 'application/pdf', data: 'JVBERi0=' } }, r);
    expect(r.code).toBe(200);
    const t = r.body.tender;
    expect(t.criteria.map(c => c.kind)).toEqual(['turnover', 'other']);
    expect(t.criteria[1].short).toBe('Company must be 10 years old');
    expect(t.items).toEqual([{ name: 'Laptop', quantity: '20', spec: '' }]);
    expect(t.documents).toEqual(['PAN', 'GST']); expect(t.closing).toBe(''); expect(t.fileName).toBe('bid.pdf'); expect(t.by).toBe('Mina');
    expect(calls[0][3]).toEqual({ mime: 'application/pdf', data: 'JVBERi0=', name: 'bid.pdf' });
  });
  it('rejects other file types, empty and oversize files, and people who cannot touch projects', async () => {
    let r = res(); await tender({ method: 'POST', body: { mime: 'application/zip', data: 'AA' } }, r); expect(r.code).toBe(400);
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: '' } }, r); expect(r.code).toBe(400);
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: 'A'.repeat(19 * 1024 * 1024) } }, r); expect(r.code).toBe(413);
    USER = { ...USER, perms: { projects: { edit: 'none', create: false } } };
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: 'AA' } }, r); expect(r.code).toBe(403);
  });
  it('says so when nothing was found', async () => {
    LLM = { criteria: [], items: [], documents: [] };
    const r = res(); await tender({ method: 'POST', body: { mime: 'image/png', data: 'AA' } }, r); expect(r.code).toBe(422);
  });
  it('the server keeps a cleaned tender on a project, and drops junk', () => {
    const doc = { projects: [], tasks: [], meetings: [], people: [], approvals: [], pipelines: {} };
    const user = { email: 'm@x.com', name: 'Mina', role: 'manager', perms: { projects: { view: 'all', edit: 'all', create: true, delete: false }, tasks: { view: 'all', edit: 'all', create: true, delete: false }, financials: true, meetings: 'edit', people: 'edit', comment: true } };
    const big = { ...cleanTender({ title: 'T', criteria: [{ kind: 'turnover', short: 'x'.repeat(500), text: 'y' }] }), evil: 'x' };
    const r = applyPatch(doc, { upsert: { projects: [{ id: 'p1', name: 'A', pipeline: 'gem', tender: big }, { id: 'p2', name: 'B', pipeline: 'gem', tender: 'garbage' }] } }, user, '2026-12-28T00:00:00.000Z');
    expect(r.doc.projects[0].tender.criteria[0].short.length).toBe(48); expect(r.doc.projects[0].tender.evil).toBeUndefined();
    expect('tender' in r.doc.projects[1]).toBe(false);
  });
});

describe('documents for an "other" chain', () => {
  it('cleans what the AI returns', () => {
    const r = cleanRequirements({ authority: 'MeitY', documents: [{ name: 'PAN' }, 'GST', { name: 'pan' }, { name: '' }], steps: ['File online', '', { text: 'Pay fee' }] });
    expect(r.documents.map(d => d.name)).toEqual(['PAN', 'GST']); expect(r.steps).toEqual(['File online', 'Pay fee']);
  });
  it('asks the model about what was written; only managers; needs text', async () => {
    LLM = { authority: 'BIS', summary: 'x', documents: [{ name: 'Test report' }], steps: [] };
    let r = res(); await docs({ method: 'POST', body: { what: 'BIS certificate' } }, r);
    expect(r.code).toBe(200); expect(r.body.documents[0].name).toBe('Test report'); expect(calls[0][1]).toContain('BIS certificate');
    r = res(); await docs({ method: 'POST', body: { what: '  ' } }, r); expect(r.code).toBe(400);
    USER = { ...USER, perms: { ...USER.perms, people: 'view' } };
    r = res(); await docs({ method: 'POST', body: { what: 'BIS' } }, r); expect(r.code).toBe(403);
  });
});

import { cleanTender as ct } from '../shared/tender.js';
describe('tender estimated value', () => {
  it('is kept as a whole rupee number, junk becomes 0', () => {
    expect(ct({ title: 'x', estimatedValue: 2500000.4 }).estimatedValue).toBe(2500000);
    expect(ct({ title: 'x', estimatedValue: '₹ 25,00,000' }).estimatedValue).toBe(2500000);
    expect(ct({ title: 'x', estimatedValue: 'n/a' }).estimatedValue).toBe(0);
    expect(ct({ title: 'x' }).estimatedValue).toBe(0);
  });
});
