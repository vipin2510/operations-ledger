// What the AI read out of a GeM tender document — kept on the project, shown as badges.
//   tender = { fileName, at, by, title, bidNo, department, summary, closing, estimatedValue,
//              criteria:[{kind, short, text, mandatory}], items:[{name, quantity, spec}],
//              documents:[string], dates:[{label, date}], fees:[{label, value}] }
// Both the server (before saving) and the browser (when loading) run the same cleaner, so the shape is always the same.
export const CRITERIA_KINDS = ['turnover', 'experience', 'company_age', 'certification', 'technical', 'location', 'other'];
const s = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const rows = (v, n) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object').slice(0, n) : []);
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

export function cleanTender(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const criteria = rows(raw.criteria, 40).map(c => ({
    kind: CRITERIA_KINDS.includes(c.kind) ? c.kind : 'other',
    short: s(c.short, 48), text: s(c.text, 600), mandatory: c.mandatory !== false,
  })).filter(c => c.short || c.text).map(c => ({ ...c, short: c.short || c.text.slice(0, 48) }));
  const items = rows(raw.items, 60).map(i => ({ name: s(i.name, 200), quantity: s(i.quantity, 60), spec: s(i.spec, 500) })).filter(i => i.name);
  const documents = (Array.isArray(raw.documents) ? raw.documents : []).map(d => s(typeof d === 'object' && d ? d.name : d, 200)).filter(Boolean).slice(0, 60);
  const dates = rows(raw.dates, 20).map(d => ({ label: s(d.label, 80), date: s(d.date, 40) })).filter(d => d.label && d.date);
  const fees = rows(raw.fees, 20).map(d => ({ label: s(d.label, 80), value: s(d.value, 80) })).filter(d => d.label && d.value);
  const t = {
    fileName: s(raw.fileName, 200), at: s(raw.at, 40), by: s(raw.by, 120),
    title: s(raw.title, 300), bidNo: s(raw.bidNo, 80), department: s(raw.department, 200),
    summary: s(raw.summary, 800), closing: day(raw.closing),
    estimatedValue: Math.max(0, Math.round(Number(String(raw.estimatedValue == null ? '' : raw.estimatedValue).replace(/[^\d.]/g, '')) || 0)),
    criteria, items, documents, dates, fees,
  };
  return criteria.length || items.length || documents.length || dates.length || fees.length || t.title || t.summary ? t : null;
}
