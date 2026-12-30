// What the AI read out of a GeM tender document — kept on the project, shown as badges.
//   tender = { fileName, at, by, title, bidNo, department, summary, closing, estimatedValue,
//              criteria:[{kind, short, text, mandatory}], items:[{name, quantity, spec}],
//              documents:[string], dates:[{label, date}], fees:[{label, value}], info:[{label, value}],
//              brief:{overview, keyFacts:[{label,value}], eligibility:{vendor,oem,either:[{criterion,requirement}]}, marks:[{parameter,marks,note}], conflicts:[{topic,detail}], missing:[], nextSteps:[]},
//              scope:[{kind, title, url, ok, error, summary, deliverables:[], penalties:[], conditions:[], schedule:[{label, when}]}] }
// Both the server (before saving) and the browser (when loading) run the same cleaner, so the shape is always the same.
export const CRITERIA_KINDS = ['turnover', 'experience', 'company_age', 'certification', 'technical', 'location', 'other'];
const s = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const rows = (v, n) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object').slice(0, n) : []);
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

export const TENDER_CATEGORIES = ['ai', 'non_ai', 'work_order'];
export const CATEGORY_LABEL = { ai: 'AI', non_ai: 'Non-AI', work_order: 'Work order' };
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
  // The brief: the whole bid in one page — what it is, key facts, who may bid (vendor / OEM / either), the marking, and where the documents disagree.
  const br = raw.brief && typeof raw.brief === 'object' && !Array.isArray(raw.brief) ? raw.brief : {};
  const el = br.eligibility && typeof br.eligibility === 'object' ? br.eligibility : {};
  const crit = v => rows(v, 30).map(x => ({ criterion: s(x.criterion, 120), requirement: s(x.requirement, 500) })).filter(x => x.criterion && x.requirement);
  const brief = {
    overview: s(br.overview, 700),
    keyFacts: rows(br.keyFacts, 30).map(d => ({ label: s(d.label, 80), value: s(d.value, 400) })).filter(d => d.label && d.value),
    eligibility: { vendor: crit(el.vendor), oem: crit(el.oem), either: crit(el.either) },
    marks: rows(br.marks, 20).map(d => ({ parameter: s(d.parameter, 120), marks: s(d.marks, 40), note: s(d.note, 400) })).filter(d => d.parameter),
    conflicts: rows(br.conflicts, 20).map(d => ({ topic: s(d.topic, 120), detail: s(d.detail, 600) })).filter(d => d.topic && d.detail),
    missing: list(br.missing, 15, 300), nextSteps: list(br.nextSteps, 12, 300),
    // The crisp sheet view: what a bidder must have, the numbers to beat (turnover, years, marks cut-off …), and the remaining terms.
    mustHave: list(br.mustHave, 25, 200),
    benchmarks: rows(br.benchmarks, 20).map(d => ({ label: s(d.label, 80), value: s(d.value, 200) })).filter(d => d.label && d.value),
    otherTerms: list(br.otherTerms, 20, 300),
  };
  const hasBrief = !!(brief.overview || brief.mustHave.length || brief.benchmarks.length || brief.otherTerms.length || brief.keyFacts.length || brief.eligibility.vendor.length || brief.eligibility.oem.length || brief.eligibility.either.length || brief.marks.length || brief.conflicts.length || brief.missing.length || brief.nextSteps.length);
  const t = {
    fileName: s(raw.fileName, 200), at: s(raw.at, 40), by: s(raw.by, 120),
    title: s(raw.title, 300), bidNo: s(raw.bidNo, 80), department: s(raw.department, 200),
    summary: s(raw.summary, 800), closing: day(raw.closing),
    // How the tender is sorted: AI / non-AI / work order, where it is, and which kind of department (forest, railway, health …).
    category: TENDER_CATEGORIES.includes(raw.category) ? raw.category : '', country: s(raw.country, 80), state: s(raw.state, 80), sector: s(raw.sector, 80),
    pdfUrl: /^https:\/\//i.test(String(raw.pdfUrl || '')) ? s(raw.pdfUrl, 600) : '',
    links: rows(raw.links, 20).map(l => ({ label: s(l.label, 120), url: /^https:\/\//i.test(String(l.url || '')) ? s(l.url, 600) : '' })).filter(l => l.url),
    estimatedValue: Math.max(0, Math.round(Number(String(raw.estimatedValue == null ? '' : raw.estimatedValue).replace(/[^\d.]/g, '')) || 0)),
    criteria, items, documents, dates, fees, info, scope, brief: hasBrief ? brief : null,
  };
  return hasBrief || criteria.length || items.length || documents.length || dates.length || fees.length || info.length || scope.length || t.title || t.summary ? t : null;
}
