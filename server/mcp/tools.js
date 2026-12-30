// What Claude can do in ledgeop through the connector. Every change goes through the same permission check as the app itself
// (applyPatch, as the signed-in user), so Claude can never do more than that person can.
import crypto from 'node:crypto';
import { loadAccess } from '../gate.js';
import { readRow, writeRow, withLock } from '../store.js';
import { applyPatch, filterDoc } from '../access.js';
import { makePatch, isEmptyPatch } from '../../shared/patch.js';
import { cleanTender, CRITERIA_KINDS } from '../../shared/tender.js';
import { tenderFromUrls } from '../routes/tender.js';
import { stageTender } from '../tenderInbox.js';

const TENDER_LEAD_DAYS = 2;
const lc = s => String(s || '').trim().toLowerCase();
const str = (v, n = 400) => String(v == null ? '' : v).trim().slice(0, n);
const iso = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
const newId = () => 'x' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const todayISO = () => new Date().toISOString().slice(0, 10);
const minusDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
const tenderLimit = p => (p && p.tender && iso(p.tender.closing) ? minusDays(p.tender.closing, TENDER_LEAD_DAYS) : '');

// Read-modify-write as this user, the same way POST /api/ledger does for a whole-document save.
async function commitAs(user, mutate) {
  return withLock('main', async () => {
    const current = await readRow('main', {});
    const view = filterDoc(current, user);
    const next = structuredClone(view);
    const out = await mutate(next);
    const patch = makePatch(view, next);
    if (isEmptyPatch(patch)) return { out, denied: [] };
    const access = await loadAccess();
    const { doc, denied } = applyPatch(current, patch, user, undefined, { users: access.users, roles: access.roles, chain: user.chain });
    await writeRow('main', doc);
    return { out, denied };
  });
}

const findProject = (doc, ref) => {
  const r = lc(ref); if (!r) return null;
  const ps = doc.projects || [];
  return ps.find(p => lc(p.id) === r) || ps.find(p => lc(p.name) === r) || ps.find(p => p.tender && lc(p.tender.bidNo) === r)
    || (ps.filter(p => lc(p.name).includes(r)).length === 1 ? ps.find(p => lc(p.name).includes(r)) : null);
};
const KV = { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } };
const CRIT = { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } };

export const TOOLS = [
  {
    name: 'add_tender_project',
    description: 'Send a GeM tender to ledgeop\'s review sheet (GeM Tenders → Review), one row per tender, with its crisp details: type (AI / non-AI / work order), country, state, department sector, bid number, closing date, value, must-haves, benchmarks, other terms, the PDF address, and the full brief (eligibility for vendor / OEM, marks, document mismatches, scope). The person then keeps or discards each row there; a kept tender becomes a project with a "Submit the bid" task due 2 days before closing. Call it once per tender. Fill in everything you know from the tender documents; leave out what they do not say.',
    inputSchema: { type: 'object', required: ['name'], properties: {
      name: { type: 'string', description: 'Project name, e.g. "Smart Class Labs — Korba 30 hostels"' },
      bidNo: { type: 'string', description: 'GeM bid number, e.g. GEM/2026/B/8405830' },
      department: { type: 'string', description: 'Buyer: ministry / department / office' },
      closing: { type: 'string', description: 'Bid end date, YYYY-MM-DD' },
      estimatedValue: { type: 'number', description: 'Estimated bid value in rupees as a plain number' },
      category: { type: 'string', enum: ['ai', 'non_ai', 'work_order'], description: 'ai = AI / machine-learning / analytics / computer-vision / chatbot work; work_order = a works or service contract done on site (civil, installation, maintenance, manpower); non_ai = everything else (supply of goods, hardware, ordinary IT)' },
      country: { type: 'string', description: 'Country of the buyer, normally India' },
      state: { type: 'string', description: 'State / union territory of the buyer, e.g. Chhattisgarh' },
      sector: { type: 'string', description: 'Kind of department in one or two words: Forest, Railway, Health, Education, Tribal welfare, Police, Municipal …' },
      pdfUrl: { type: 'string', description: 'The address (https) of the tender PDF' },
      links: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, url: { type: 'string' } }, required: ['label', 'url'] }, description: 'Other document addresses of the bid' },
      mustHave: { type: 'array', items: { type: 'string' }, description: 'Short must-have list, a few words each: registrations, certificates (ISO 9001), OEM authorisation, affidavits, EMD, MSE / local-content rules' },
      benchmarks: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] }, description: 'The numbers to meet: minimum turnover, years of experience, similar orders, registration age, marks cut-off, minimum product specs, delivery days' },
      otherTerms: { type: 'array', items: { type: 'string' }, description: 'Remaining terms, one short line each: payment terms, penalties, security deposit / PBG, warranty, delivery schedule, pre-bid meeting' },
      overview: { type: 'string', description: 'What the bid is, in two plain sentences' },
      keyFacts: { ...KV, description: 'Buyer, last date, estimated value, EMD and exemptions, delivery, warranty, selection method, security deposit' },
      eligibility: { type: 'object', description: 'Every eligibility condition once, by who must satisfy it', properties: { vendor: CRIT, oem: CRIT, either: CRIT } },
      criteria: { type: 'array', description: 'One badge per key condition', items: { type: 'object', properties: { kind: { type: 'string', enum: CRITERIA_KINDS }, short: { type: 'string', description: 'At most 6 words, e.g. "Turnover ₹56.85 L+"' }, text: { type: 'string' }, mandatory: { type: 'boolean' } }, required: ['kind', 'short', 'text'] } },
      marks: { type: 'array', items: { type: 'object', properties: { parameter: { type: 'string' }, marks: { type: 'string' }, note: { type: 'string' } }, required: ['parameter', 'marks'] } },
      conflicts: { type: 'array', description: 'Where the GeM page and the documents disagree', items: { type: 'object', properties: { topic: { type: 'string' }, detail: { type: 'string' } }, required: ['topic', 'detail'] } },
      missing: { type: 'array', items: { type: 'string' }, description: 'What the documents do not state (quantities, sub-contracting…)' },
      nextSteps: { type: 'array', items: { type: 'string' }, description: 'What to clarify with the buyer before spending on EMD' },
      items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, quantity: { type: 'string' }, spec: { type: 'string' } }, required: ['name'] } },
      documents: { type: 'array', items: { type: 'string' }, description: 'Documents the bidder must attach' },
      dates: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, date: { type: 'string' } }, required: ['label', 'date'] }, description: 'Pre-bid meeting, opening, validity…' },
      fees: { ...KV, description: 'EMD, tender fee, performance security, payment terms' },
      scopeSummary: { type: 'string' },
      deliverables: { type: 'array', items: { type: 'string' } },
      penalties: { type: 'array', items: { type: 'string' } },
      schedule: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, when: { type: 'string' } }, required: ['label', 'when'] } },
    } },
  },
  {
    name: 'add_tender_from_links',
    description: 'Send a GeM tender to ledgeop\'s review sheet from the direct web addresses of its documents — ledgeop downloads and reads them itself (the bid document, every linked PDF, the buyer\'s terms page and the product catalogue), writes the brief, sorts it (AI / non-AI / work order, state, department sector) and puts it on the review sheet to be kept or discarded. Use this when the user gives you links instead of the files. Takes about half a minute. Only https addresses on gem.gov.in work.',
    inputSchema: { type: 'object', required: ['urls'], properties: {
      urls: { type: 'array', items: { type: 'string' }, description: 'Direct PDF addresses: the bid document first if there is one, then the linked documents (up to 10)' },
      name: { type: 'string', description: 'Project name; leave out to use the tender\'s own title' },
      bidNo: { type: 'string', description: 'The full GeM bid number, e.g. GEM/2026/B/8405830 — pass it whenever you know it (the linked documents often do not carry it)' },
      closing: { type: 'string', description: 'Bid end date YYYY-MM-DD, if you know it' },
      department: { type: 'string', description: 'Buyer / department, if you know it' },
    } },
  },
  {
    name: 'list_projects',
    description: 'List projects in ledgeop (name, client, pipeline, status, bid number, closing date, open tasks). Use it to check whether a tender is already there.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Part of a name, client or bid number' }, limit: { type: 'number' } } },
  },
  {
    name: 'add_task',
    description: 'Add a task in ledgeop, optionally on a project (by name, id or bid number). For a tender project the due date is kept at least 2 days before the bid closes.',
    inputSchema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, project: { type: 'string' }, due: { type: 'string', description: 'YYYY-MM-DD' }, assignee: { type: 'string', description: 'Person name; default is you' }, priority: { type: 'string', enum: ['high', 'normal', 'low'] } } },
  },
  {
    name: 'list_pipelines',
    description: 'List the pipelines (sections) in ledgeop with their keys and stages. Use it before add_project to pick the pipeline.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'add_project',
    description: 'Add a project to a pipeline in ledgeop right away (for GeM tenders use add_tender_project instead, which goes to the review sheet). The pipeline must be one that already exists (pick it from the list; create one with create_pipeline if needed).',
    inputSchema: { type: 'object', required: ['name', 'pipeline'], properties: {
      name: { type: 'string', description: 'Project name' },
      pipeline: { type: 'string', description: 'The pipeline the project goes in — one of the existing pipelines' },
      client: { type: 'string', description: 'Client / department / institution' },
      value: { type: 'number', description: 'Value in rupees as a plain number' },
      target: { type: 'number', description: 'Target in rupees as a plain number' },
      status: { type: 'string', enum: ['pipeline', 'sanctioned', 'completed'] },
      owner: { type: 'string', description: 'Person who owns it on the ledgeop side (default: the signed-in person)' },
      contact: { type: 'string', description: 'Contact name, phone or email at the client' },
      notes: { type: 'string' },
      firstTask: { type: 'string', description: 'Optional first task to create on the project' },
      firstTaskDue: { type: 'string', description: 'YYYY-MM-DD' },
    } },
  },
  {
    name: 'create_pipeline',
    description: 'Create a new pipeline (section) in ledgeop. Only people allowed to manage pipelines can do this. Give it a name and, if you like, its stages in order (default: Lead, Discuss, Proposal, Approved, Delivered, Paid).',
    inputSchema: { type: 'object', required: ['name'], properties: {
      name: { type: 'string', description: 'Pipeline name, e.g. "Consulting"' },
      stages: { type: 'array', items: { type: 'string' }, description: 'Stage names in order, e.g. ["Lead","Quote","Won"]' },
    } },
  },
];

const mkTask = (user, over) => ({ id: newId(), title: '', assignees: [user.name], priority: 'normal', order: 0, projectId: null, pipeline: null, due: '', status: 'open', column: 'todo', createdBy: user.email, createdByName: user.name, source: 'project', createdAt: todayISO(), completedAt: null, delayReason: null, notifiedAt: null, seen: [], doneAt: null, doneBy: null, doneByEmail: null, history: [], ...over });

async function addTender(user, a) {
  const name = str(a.name, 200);
  if (!name) throw new Error('The project needs a name.');
  const closing = iso(a.closing);
  const tender = cleanTender({
    fileName: 'added from Claude', at: new Date().toISOString(), by: user.name, title: name, bidNo: str(a.bidNo, 80), department: str(a.department, 200), summary: str(a.overview, 800), closing,
    estimatedValue: Number(a.estimatedValue) || 0, criteria: a.criteria, items: a.items, documents: a.documents, dates: a.dates, fees: a.fees, info: a.keyFacts,
    scope: (a.scopeSummary || (a.deliverables || []).length || (a.penalties || []).length || (a.schedule || []).length) ? [{ kind: 'scope', title: 'Scope of work (from Claude)', ok: true, summary: a.scopeSummary, deliverables: a.deliverables, penalties: a.penalties, schedule: a.schedule }] : [],
    category: a.category, country: a.country, state: a.state, sector: a.sector, pdfUrl: a.pdfUrl, links: a.links,
    brief: { overview: a.overview, keyFacts: a.keyFacts, eligibility: a.eligibility, marks: a.marks, conflicts: a.conflicts, missing: a.missing, nextSteps: a.nextSteps, mustHave: a.mustHave, benchmarks: a.benchmarks, otherTerms: a.otherTerms },
  });
  if (!tender) throw new Error('There was nothing about the tender to save.');
  return stage(user, tender, name);
}

// Claude never writes projects directly: the tender goes to the review sheet (GeM Tenders → Review), where it is kept or discarded.
async function stage(user, tender, name, pdf) {
  const r = await stageTender({ by: user.email, byName: user.name, name, tender, pdf });
  return (r.replaced ? 'Updated the waiting entry for ' : 'Sent to the review sheet: ') + '“' + name + '”' + (tender.bidNo ? ' (' + tender.bidNo + ')' : '') + '. ' + r.pending + ' tender' + (r.pending === 1 ? ' is' : 's are') + ' waiting for the person to keep or discard in ledgeop → GeM Tenders → Review. Nothing is added to the projects until they keep it.';
}

// Put a cleaned tender into ledgeop: a new project in the GeM Tenders pipeline (or update the one with the same bid number) and its "submit the bid" task.
export async function storeTender(user, tender, name) {
  const r = await commitAs(user, doc => {
    if (!doc.pipelines || !doc.pipelines.gem) throw new Error('There is no GeM Tenders pipeline in ledgeop.');
    const bid = lc(tender.bidNo);
    const had = bid && (doc.projects || []).find(p => p.tender && lc(p.tender.bidNo) === bid);
    if (had) { had.tender = tender; had.updatedAt = todayISO(); return { id: had.id, created: false, task: null, taskId: '' }; }
    const id = newId();
    const proj = { id, pipeline: 'gem', name, client: tender.department, firm: '', firms: [], value: tender.estimatedValue || 0, target: 0, status: 'pipeline', contact: '', assignee: user.name, members: [], requests: [], docs: '', docsAt: '', docsBy: '', steps: [], nextStep: '', nextDue: '', notes: [tender.bidNo && 'Bid no: ' + tender.bidNo, tender.summary].filter(Boolean).join('\n'), stages: {}, createdAt: todayISO(), updatedAt: todayISO(), tender };
    doc.projects.push(proj);
    let due = tenderLimit(proj);
    if (!due || due < todayISO()) due = '';
    const t = mkTask(user, { title: 'Submit the bid on GeM' + (tender.bidNo ? ' (' + tender.bidNo + ')' : ''), projectId: id, pipeline: 'gem', due, order: (doc.tasks || []).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1 });
    doc.tasks.push(t);
    return { id, created: true, task: t.title, taskId: t.id, due };
  });
  if (r.denied && r.denied.length) throw new Error('ledgeop did not allow this change for you (' + r.denied.slice(0, 3).join(', ') + ').');
  const msg = r.out.created
    ? 'Added the project “' + name + '” to the GeM Tenders pipeline (id ' + r.out.id + ')' + (r.out.due ? ', with the task “' + r.out.task + '” due ' + r.out.due + '.' : '.')
    : 'A project with bid number ' + tender.bidNo + ' already existed (id ' + r.out.id + '); its tender details were updated.';
  return { ...r.out, msg };
}

// Undo a keep: take away the project (and its "submit the bid" task) that the keep created.
export async function removeKept(user, projectId, taskId) {
  const r = await commitAs(user, doc => {
    doc.projects = (doc.projects || []).filter(p => p.id !== projectId);
    doc.tasks = (doc.tasks || []).filter(t => t.id !== taskId && t.projectId !== projectId);
  });
  if (r.denied && r.denied.length) throw new Error('You are not allowed to delete that project, so the keep cannot be undone here.');
}

// ledgeop reads the PDFs itself with its own AI; the answer tells Claude what went in, so it can report it to the person.
async function addFromLinks(user, a) {
  const r = await tenderFromUrls(a.urls, user.name);
  if (!r.ok) throw new Error(r.error);
  const t = cleanTender({ ...r.tender, ...(str(a.bidNo, 80) ? { bidNo: str(a.bidNo, 80) } : {}), ...(iso(a.closing) ? { closing: iso(a.closing) } : {}), ...(str(a.department, 200) ? { department: str(a.department, 200) } : {}) });
  const name = str(a.name, 200) || str(t.title, 200) || ('Tender ' + (t.bidNo || ''));
  const msg = await stage(user, t, name, r.pdf);
  const b = t.brief || {};
  const n = x => (Array.isArray(x) ? x.length : 0);
  const docs = (t.scope || []).filter(s => s.ok).length;
  return msg + '\nRead ' + docs + ' linked document(s). Eligibility conditions found: vendor ' + n(b.eligibility && b.eligibility.vendor) + ', OEM ' + n(b.eligibility && b.eligibility.oem) + ', either ' + n(b.eligibility && b.eligibility.either) + '; marking rows ' + n(b.marks) + '; mismatches between documents ' + n(b.conflicts) + '.'
    + (b.overview ? '\nOverview: ' + b.overview : '') + (n(b.conflicts) ? '\nMismatches: ' + b.conflicts.map(c => c.topic).join('; ') : '') + (n(b.missing) ? '\nNot stated in the documents: ' + b.missing.join('; ').slice(0, 300) : '') + '\nThe full brief is in the project under Tender details.';
}

async function listProjects(user, a) {
  const doc = filterDoc(await readRow('main', {}), user);
  const q = lc(a.query);
  const rows = (doc.projects || []).filter(p => !q || lc(p.name).includes(q) || lc(p.client).includes(q) || (p.tender && lc(p.tender.bidNo).includes(q)))
    .slice(0, Math.min(Number(a.limit) || 25, 50))
    .map(p => ({ id: p.id, name: p.name, client: p.client, pipeline: p.pipeline, status: p.status, bidNo: p.tender && p.tender.bidNo || '', closing: p.tender && p.tender.closing || '', openTasks: (doc.tasks || []).filter(t => t.projectId === p.id && t.status !== 'done').length }));
  return rows.length ? JSON.stringify(rows, null, 1) : 'No projects match.';
}

async function addTask(user, a) {
  const title = str(a.title, 300);
  if (!title) throw new Error('The task needs a title.');
  const r = await commitAs(user, doc => {
    const p = a.project ? findProject(doc, a.project) : null;
    if (a.project && !p) throw new Error('I could not find a single project matching “' + a.project + '”. Use list_projects first.');
    let due = iso(a.due); let moved = false;
    const lim = p ? tenderLimit(p) : '';
    if (lim && lim >= todayISO() && (!due || due > lim)) { due = lim; moved = true; }
    const t = mkTask(user, { title, projectId: p ? p.id : null, pipeline: p ? p.pipeline : null, due, priority: ['high', 'normal', 'low'].includes(a.priority) ? a.priority : 'normal', assignees: [str(a.assignee, 120) || user.name], source: p ? 'project' : 'manual', order: (doc.tasks || []).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1 });
    doc.tasks.push(t);
    return { project: p && p.name, due, moved };
  });
  if (r.denied && r.denied.length) throw new Error('ledgeop did not allow this change for you.');
  return 'Task added' + (r.out.project ? ' on “' + r.out.project + '”' : '') + (r.out.due ? ', due ' + r.out.due + (r.out.moved ? ' (kept 2 days before the bid closes)' : '') : '') + '.';
}

const DEFAULT_STAGES = ['Lead', 'Discuss', 'Proposal', 'Approved', 'Delivered', 'Paid'];
const slug = s => lc(s).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
const pipeKey = (doc, ref) => { const r = lc(ref); return Object.keys(doc.pipelines || {}).find(k => lc(k) === r || lc(doc.pipelines[k].label) === r) || ''; };

async function listPipelines(user) {
  const doc = filterDoc(await readRow('main', {}), user);
  return JSON.stringify(Object.entries(doc.pipelines || {}).map(([key, p]) => ({ key, label: p.label, stages: (p.stages || []).map(s => s.label) })), null, 1);
}

async function createPipeline(user, a) {
  const label = str(a.name, 60);
  if (!label) throw new Error('The pipeline needs a name.');
  const names = (Array.isArray(a.stages) && a.stages.length ? a.stages : DEFAULT_STAGES).map(s => str(s, 40)).filter(Boolean).slice(0, 12);
  if (!names.length) throw new Error('A pipeline needs at least one stage.');
  const r = await commitAs(user, doc => {
    doc.pipelines = doc.pipelines || {};
    if (pipeKey(doc, label)) throw new Error('A pipeline called “' + label + '” already exists.');
    let key = slug(label) || 'sec_' + crypto.randomBytes(2).toString('hex'); const base = key; let n = 2;
    while (doc.pipelines[key]) key = base + '_' + (n++);
    const used = new Set();
    doc.pipelines[key] = { label, icon: 'building', examples: [], stages: names.map((nm, i) => { let id = slug(nm) || 'st_' + i; while (used.has(id)) id += '_' + i; used.add(id); return { id, label: nm, full: nm }; }) };
    return { key };
  });
  if (r.denied && r.denied.length) throw new Error('You are not allowed to create pipelines in ledgeop (only people who manage pipelines can).');
  return 'Created the pipeline “' + label + '” (key ' + r.out.key + ') with stages: ' + names.join(' → ') + '.';
}

async function addProject(user, a) {
  const name = str(a.name, 200);
  if (!name) throw new Error('The project needs a name.');
  const r = await commitAs(user, doc => {
    const key = pipeKey(doc, a.pipeline);
    if (!key) throw new Error('There is no pipeline “' + str(a.pipeline, 60) + '”. Pipelines here: ' + Object.values(doc.pipelines || {}).map(p => p.label).join(', ') + '. Use create_pipeline to make a new one.');
    const id = newId();
    const num = v => Math.max(0, Math.round(Number(v) || 0));
    const proj = { id, pipeline: key, name, client: str(a.client, 200), firm: '', firms: [], value: num(a.value), target: num(a.target), status: ['pipeline', 'sanctioned', 'completed'].includes(a.status) ? a.status : 'pipeline', contact: str(a.contact, 200), assignee: str(a.owner, 120) || user.name, members: [], requests: [], docs: '', docsAt: '', docsBy: '', steps: [], nextStep: '', nextDue: '', notes: str(a.notes, 2000), stages: {}, createdAt: todayISO(), updatedAt: todayISO() };
    doc.projects.push(proj);
    let task = '';
    if (str(a.firstTask, 300)) {
      const t = mkTask(user, { title: str(a.firstTask, 300), projectId: id, pipeline: key, due: iso(a.firstTaskDue), assignees: [proj.assignee], order: (doc.tasks || []).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1 });
      doc.tasks.push(t); task = t.title;
    }
    return { id, pipeline: doc.pipelines[key].label, task };
  });
  if (r.denied && r.denied.length) throw new Error('ledgeop did not allow this for you (' + r.denied.slice(0, 3).join(', ') + ') — you may not be allowed to create projects.');
  return 'Added the project “' + name + '” to the ' + r.out.pipeline + ' pipeline (id ' + r.out.id + ')' + (r.out.task ? ', with the task “' + r.out.task + '”' : '') + '.';
}

// The tool list is built per person, so the pipeline is a real choice: only the pipelines that exist.
export async function toolsFor(user) {
  let keys = [];
  try { const doc = filterDoc(await readRow('main', {}), user); keys = Object.values(doc.pipelines || {}).map(p => p.label); } catch { /* no list: free text */ }
  return TOOLS.map(t => t.name !== 'add_project' || !keys.length ? t : { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, pipeline: { type: 'string', enum: keys, description: 'The pipeline the project goes in (choose one)' } } } });
}

export async function callTool(user, name, args) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'add_tender_project') return addTender(user, a);
  if (name === 'add_tender_from_links') return addFromLinks(user, a);
  if (name === 'list_projects') return listProjects(user, a);
  if (name === 'add_task') return addTask(user, a);
  if (name === 'list_pipelines') return listPipelines(user);
  if (name === 'add_project') return addProject(user, a);
  if (name === 'create_pipeline') return createPipeline(user, a);
  throw new Error('Unknown tool ' + name);
}
