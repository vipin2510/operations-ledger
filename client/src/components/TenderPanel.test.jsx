// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ToastProvider } from '../context/ToastContext.jsx';
import { DialogProvider } from '../context/DialogContext.jsx';
import { TenderPanel, tenderBadges } from './TenderPanel.jsx';

const T = {
  title: 'Laptops', bidNo: 'GEM/2026/B/1', department: 'Forest Dept', summary: 'Buy 20 laptops.', closing: '2027-01-10', fileName: 'bid.pdf', at: '2026-12-28T10:00:00Z', by: 'Mina',
  criteria: [{ kind: 'turnover', short: 'Turnover ₹1 Cr+', text: 'Turnover of at least ₹1 Cr', mandatory: true }, { kind: 'company_age', short: 'Company 10+ yrs old', text: '10 years', mandatory: true }],
  items: [{ name: 'Laptop', quantity: '20', spec: '' }], documents: ['PAN', 'GST'], dates: [], fees: [{ label: 'EMD', value: '₹50,000' }],
};
const wrap = ui => <ToastProvider><DialogProvider>{ui}</DialogProvider></ToastProvider>;

describe('GeM tender panel', () => {
  it('asks for the upload when there is no tender yet', () => {
    const h = renderToStaticMarkup(wrap(<TenderPanel tender={null} onChange={() => {}} />));
    expect(h).toContain('Upload the tender'); expect(h).not.toContain('tn-badges');
  });
  it('shows one badge per condition plus a badge for each group that has something', () => {
    expect(tenderBadges(T).map(b => b.label)).toEqual(['Turnover ₹1 Cr+', 'Company 10+ yrs old', 'Items & services', 'Documents to attach', 'Fees & money']);
    const h = renderToStaticMarkup(wrap(<TenderPanel tender={T} onChange={() => {}} />));
    expect(h).toContain('Turnover ₹1 Cr+'); expect(h).toContain('Company 10+ yrs old'); expect(h).toContain('Click a badge'); expect(h).toContain('Forest Dept');
  });
});

describe('badges for the linked documents', () => {
  it('adds scope, penalties, schedule, buyer conditions and buyer & terms badges, and ignores unreadable documents', () => {
    const ok = { ok: true, kind: 'scope', title: 'Scope of Work', url: 'https://x', summary: 's', deliverables: ['a', 'b'], penalties: ['p'], conditions: ['c1', 'c2'], schedule: [{ label: 'Install', when: '30 days' }] };
    const bad = { ok: false, kind: 'other', title: 'bad', url: 'https://y', error: '404', deliverables: ['zzz'], penalties: ['zzz'], conditions: [], schedule: [] };
    const b = tenderBadges({ criteria: [], items: [], documents: [], dates: [], fees: [], info: [{ label: 'Pre-bid', value: 'x' }], scope: [ok, bad] });
    expect(b.map(x => x.label)).toEqual(['Buyer & terms', 'Scope of work', 'Penalties & SLA', 'Delivery schedule', 'Buyer’s conditions']);
    expect(b.find(x => x.id === 'scope').count).toBe(2); expect(b.find(x => x.id === 'penalties').count).toBe(1);
  });
});

import { TenderView } from './TenderPanel.jsx';
describe('the tender as seen from a project list', () => {
  it('shows the title, buyer, closing date and every badge, read-only', () => {
    const t = { title: 'Smart Class Lab', bidNo: 'GEM/2026/B/1', department: 'Tribal Welfare', closing: '2027-01-11', summary: 's', fileName: 'bid.pdf', at: '2026-12-29', by: 'Mina',
      criteria: [{ kind: 'turnover', short: 'Turnover ₹56.85 L', text: 'x', mandatory: true }], items: [], documents: ['PAN'], dates: [], fees: [{ label: 'EMD', value: '₹1,13,700' }], info: [{ label: 'Pre-bid', value: 'x' }],
      scope: [{ ok: true, kind: 'scope', title: 'Scope', url: 'https://x', summary: 's', deliverables: ['a'], penalties: ['p'], conditions: [], schedule: [] }] };
    const h = renderToStaticMarkup(<TenderView tender={t} />);
    for (const w of ['Smart Class Lab', 'GEM/2026/B/1', 'closes 2027-01-11', 'Turnover ₹56.85 L', 'Scope of work', 'Penalties &amp; SLA', 'Fees &amp; money', 'Buyer &amp; terms']) expect(h).toContain(w);
    expect(h).not.toContain('Replace'); expect(h).not.toContain('Remove');
  });
});

import { briefText } from './TenderPanel.jsx';
describe('the bid brief', () => {
  const brief = { overview: 'Panels for 30 hostels.', keyFacts: [{ label: 'Last date', value: '11-01-2027 3:00 PM' }, { label: 'EMD', value: '₹1,13,700' }],
    eligibility: { vendor: [{ criterion: 'Turnover', requirement: '₹56.85 lakh' }], oem: [{ criterion: 'Turnover', requirement: '₹4.55 crore' }], either: [{ criterion: '15 years registered', requirement: 'OEM/Bidder' }] },
    marks: [{ parameter: 'Experience', marks: '45', note: 'unclear' }], conflicts: [{ topic: 'Security deposit', detail: 'GeM: No; document: 3%' }], missing: ['Quantity'], nextSteps: ['Ask the buyer in writing'] };
  const t = { title: 'Smart class', bidNo: 'GEM/2026/B/1', criteria: [], items: [], documents: [], dates: [], fees: [], info: [], scope: [], brief };
  it('is shown as tables, with the vendor / OEM / either split and the disagreements', () => {
    const h = renderToStaticMarkup(<ToastProvider><TenderView tender={t} /></ToastProvider>);
    for (const w of ['Bid brief', 'Panels for 30 hostels.', 'Last date', 'Vendor (bidder)', 'OEM (manufacturer)', 'Vendor or OEM', 'Marks', 'Where the documents disagree', 'Security deposit', 'Not stated in the documents', 'Before you spend', 'Copy as text']) expect(h).toContain(w);
  });
  it('copies as plain text in the same order', () => {
    const x = briefText(t);
    expect(x.split('\n')[0]).toBe('Smart class — GEM/2026/B/1');
    expect(x).toContain('• Last date: 11-01-2027 3:00 PM'); expect(x).toContain('ELIGIBILITY — VENDOR (BIDDER)\n• Turnover: ₹56.85 lakh');
    expect(x.indexOf('KEY FACTS')).toBeLessThan(x.indexOf('ELIGIBILITY — VENDOR')); expect(x.indexOf('MARKS')).toBeLessThan(x.indexOf('WHERE THE DOCUMENTS DISAGREE'));
    expect(briefText({ criteria: [] })).toBe('');
  });
});
