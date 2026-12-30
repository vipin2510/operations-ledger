// What one tender shows as a row of the review sheet, kept short. Pure functions so they can be tested.
import { CATEGORY_LABEL } from '../../../shared/tender.js';

const lc = s => String(s || '').toLowerCase();
export const typeLabel = t => CATEGORY_LABEL[t && t.category] || '—';

export function emdOf(t) {
  const facts = [...((t.brief && t.brief.keyFacts) || []), ...(t.fees || [])];
  const hit = facts.find(f => /\bemd\b|earnest/i.test(f.label) && !/exempt/i.test(f.label));
  return hit ? hit.value : '';
}
// The short must-have chips: the brief's list, else the mandatory criteria badges.
export function mustHaves(t) {
  const b = t.brief && t.brief.mustHave;
  if (b && b.length) return b;
  return (t.criteria || []).filter(c => c.mandatory !== false).map(c => c.short);
}
// "Turnover: 50% of bid value" lines: the brief's benchmarks, else the numeric-looking criteria.
export function benchmarkLines(t) {
  const b = t.brief && t.brief.benchmarks;
  if (b && b.length) return b.map(x => x.label + ': ' + x.value);
  return (t.criteria || []).filter(c => ['turnover', 'experience', 'age'].includes(c.kind)).map(c => c.short);
}
export const otherTerms = t => (t.brief && t.brief.otherTerms) || [];
export const pdfLinks = t => {
  const out = [];
  if (t.pdfUrl) out.push({ label: 'Tender PDF', url: t.pdfUrl });
  for (const l of t.links || []) if (!out.some(o => o.url === l.url)) out.push(l);
  return out;
};
export const searchText = i => lc([i.name, i.tender && i.tender.bidNo, i.tender && i.tender.department, i.tender && i.tender.state, i.tender && i.tender.sector].join(' '));
