// What the AI read out of a GeM tender document — kept on the project, shown as badges.
//   tender = { fileName, at, by, title, bidNo, department, summary, closing, estimatedValue,
//              criteria:[{kind, short, text, mandatory}], items:[{name, quantity, spec}],
//              documents:[string], dates:[{label, date}], fees:[{label, value}], info:[{label, value}],
//              scope:[{kind, title, url, ok, error, summary, deliverables:[], penalties:[], conditions:[], schedule:[{label, when}]}] }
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
  // "Buyer & terms": contract period, evaluation method, QCBS, MII / MSE, buyer e-mails, consignee, beneficiary…
  const info = rows(raw.info, 40).map(d => ({ label: s(d.label, 80), value: s(d.value, 300) })).filter(d => d.label && d.value);
  // What the linked documents (Scope of Work, specifications, the buyer's extra terms) say.
  const list = (v, n, m) => (Array.isArray(v) ? v : []).map(x => s(typeof x === 'object' && x ? (x.text || x.name || x.label || '') : x, m)).filter(Boolean).slice(0, n);
  const scope = rows(raw.scope, 10).map(a => ({
    kind: ['scope', 'specification', 'atc', 'other'].includes(a.kind) ? a.kind : 'other', title: s(a.title, 160), url: s(a.url, 600), ok: a.ok !== false, error: s(a.error, 160),
    summary: s(a.summary, 1500), deliverables: list(a.deliverables, 40, 300), penalties: list(a.penalties, 25, 300), conditions: list(a.conditions, 40, 400),
    schedule: rows(a.schedule, 20).map(d => ({ label: s(d.label, 120), when: s(d.when, 120) })).filter(d => d.label),
  })).filter(a => a.title || a.url || a.summary);
  const t = {
    fileName: s(raw.fileName, 200), at: s(raw.at, 40), by: s(raw.by, 120),
    title: s(raw.title, 300), bidNo: s(raw.bidNo, 80), department: s(raw.department, 200),
    summary: s(raw.summary, 800), closing: day(raw.closing),
    estimatedValue: Math.max(0, Math.round(Number(String(raw.estimatedValue == null ? '' : raw.estimatedValue).replace(/[^\d.]/g, '')) || 0)),
    criteria, items, documents, dates, fees, info, scope,
  };
  return criteria.length || items.length || documents.length || dates.length || fees.length || info.length || scope.length || t.title || t.summary ? t : null;
}
