// What one tender shows as a row of the review sheet, kept short. Pure functions so they can be tested.
import { CATEGORY_LABEL } from '../../../shared/tender.js';

const lc = s => String(s || '').toLowerCase();
export const typeLabel = t => CATEGORY_LABEL[t && t.category] || '—';

export function emdOf(t) {
  const facts = [...((t.brief && t.brief.keyFacts) || []), ...(t.fees || [])];
  const hit = facts.find(f => /\bemd\b|earnest/i.test(f.label) && !/exempt/i.test(f.label));
  return hit ? hit.value : '';
}
// The tender's total value: the figure Claude sent, else a value-like fact from the brief (Total / Estimated / Contract value). Returns { amount, text } — amount in rupees when it is a plain number.
export function valueOf(t) {
  if (t.estimatedValue) return { amount: t.estimatedValue, text: '' };
  const facts = [...((t.brief && t.brief.keyFacts) || []), ...(t.fees || []), ...(t.info || [])];
  const hit = facts.find(f => /value|worth|cost|amount/i.test(f.label || '') && !/emd|earnest|security|fee|penalt|exempt|per\s/i.test(f.label || '') && String(f.value || '').trim());
  if (!hit) return { amount: 0, text: '' };
  const v = String(hit.value).trim(); const n = Number(v.replace(/[₹,\s]|rs\.?|inr|\/-/gi, ''));
  return Number.isFinite(n) && n > 0 && /^[\d.,\s₹]+(rs\.?|inr|\/-)?$/i.test(v) ? { amount: Math.round(n), text: '' } : { amount: 0, text: v };
}
// The short must-have chips: the brief's list, else the mandatory criteria badges.
export function mustHaves(t) {
  const b = t.brief && t.brief.mustHave;
  if (b && b.length) return b;
  return (t.criteria || []).filter(c => c.mandatory !== false).map(c => c.short);
}
// Benchmarks as rows { label, value }: the brief's benchmarks, else the numeric-looking criteria.
export function benchmarkRows(t) {
  const b = t.brief && t.brief.benchmarks;
  if (b && b.length) return b.map(x => ({ label: x.label, value: x.value }));
  return (t.criteria || []).filter(c => ['turnover', 'experience', 'company_age', 'age'].includes(c.kind)).map(c => ({ label: c.short, value: '' }));
}
export const otherTerms = t => (t.brief && t.brief.otherTerms) || [];
export const pdfLinks = t => {
  const out = [];
  if (t.pdfUrl) out.push({ label: 'Tender PDF', url: t.pdfUrl });
  for (const l of t.links || []) if (!out.some(o => o.url === l.url)) out.push(l);
  return out;
};
export const searchText = i => lc([i.name, i.tender && i.tender.bidNo, i.tender && i.tender.department, i.tender && i.tender.state, i.tender && i.tender.sector].join(' '));
