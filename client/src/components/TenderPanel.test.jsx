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
