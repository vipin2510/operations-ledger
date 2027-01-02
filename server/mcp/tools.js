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
import { cleanOem, OEM_STATUS } from '../../shared/oem.js';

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

// ── Everything else Claude may do: read, change and delete tasks, projects, meetings, contacts and follow-ups. All of it goes through commitAs → applyPatch as the signed-in person. ──
const S = { type: 'string' };
const NEW_TOOLS = [
  { name: 'get_project', description: 'Full details of one project: status, client, value, notes, contact, stages, its tasks, its OEMs, and for a tender everything ledgeop read from it — items to supply, OEM / vendor eligibility, ATC and scope conditions, deliverables. Read this first when asked to find the OEMs a tender needs.', inputSchema: { type: 'object', required: ['project'], properties: { project: { type: 'string', description: 'Name, id or bid number' } } } },
  { name: 'update_project', description: 'Change a project: name, client, status, value, target, owner, contact, notes (appended unless replaceNotes), or mark a stage in_progress/done.', inputSchema: { type: 'object', required: ['project'], properties: { project: S, name: S, client: S, status: { type: 'string', enum: ['pipeline', 'sanctioned', 'completed'] }, value: { type: 'number' }, target: { type: 'number' }, owner: S, contact: S, notes: { type: 'string', description: 'Text added to the notes' }, replaceNotes: { type: 'boolean' }, stage: { type: 'string', description: 'Stage name of its pipeline' }, stageStatus: { type: 'string', enum: ['in_progress', 'done', 'clear'] } } } },
  { name: 'delete_project', description: 'Permanently delete a project and its tasks. Ask the person first, and pass confirm: true only after they agreed.', inputSchema: { type: 'object', required: ['project', 'confirm'], properties: { project: S, confirm: { type: 'boolean' } } } },
  { name: 'list_tasks', description: 'List tasks. Filter by assignee (name), project, status (open/done/all, default open), overdue, or due on/before a date.', inputSchema: { type: 'object', properties: { assignee: S, project: S, status: { type: 'string', enum: ['open', 'done', 'all'] }, overdue: { type: 'boolean' }, dueBefore: { type: 'string', description: 'YYYY-MM-DD' }, limit: { type: 'number' } } } },
  { name: 'update_task', description: 'Change a task (found by id or by its title): title, due date, assignee, priority, or mark it done / open again.', inputSchema: { type: 'object', required: ['task'], properties: { task: { type: 'string', description: 'Task id or (part of) its title' }, title: S, due: S, assignee: S, priority: { type: 'string', enum: ['high', 'normal', 'low'] }, status: { type: 'string', enum: ['open', 'done'] } } } },
  { name: 'delete_task', description: 'Delete a task. Ask the person first, and pass confirm: true only after they agreed.', inputSchema: { type: 'object', required: ['task', 'confirm'], properties: { task: S, confirm: { type: 'boolean' } } } },
  { name: 'list_meetings', description: 'List meetings and visits, nearest first (upcoming ones first, then past). kind: meet or visit.', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['meet', 'visit'] }, upcomingOnly: { type: 'boolean' }, limit: { type: 'number' } } } },
  { name: 'add_meeting', description: 'Add a meeting or a visit (kind visit = a place to go; attendees are then the people to meet).', inputSchema: { type: 'object', required: ['title'], properties: { title: S, datetime: { type: 'string', description: 'YYYY-MM-DDTHH:MM' }, location: S, attendees: { type: 'array', items: S }, agenda: S, kind: { type: 'string', enum: ['meet', 'visit'] }, project: { type: 'string', description: 'Project it is about (optional)' } } } },
  { name: 'update_meeting', description: 'Change a meeting or visit (found by id or title): title, time, place, attendees, agenda, summary, or mark it done.', inputSchema: { type: 'object', required: ['meeting'], properties: { meeting: S, title: S, datetime: S, location: S, attendees: { type: 'array', items: S }, agenda: S, summary: S, done: { type: 'boolean' } } } },
  { name: 'delete_meeting', description: 'Delete a meeting or visit. Ask the person first, then pass confirm: true.', inputSchema: { type: 'object', required: ['meeting', 'confirm'], properties: { meeting: S, confirm: { type: 'boolean' } } } },
  { name: 'list_people', description: 'Search the contacts (clients, officials): name, phone, email, role, note.', inputSchema: { type: 'object', properties: { query: S, limit: { type: 'number' } } } },
  { name: 'add_person', description: 'Add a contact to the address book.', inputSchema: { type: 'object', required: ['name'], properties: { name: S, phone: S, email: S, role: S, note: S } } },
  { name: 'list_team', description: 'The team: names, roles and who reports to whom (what you are allowed to see).', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_followups', description: 'Open follow-ups across approvals / chains, with their dates and owners (soonest first).', inputSchema: { type: 'object', properties: { owner: S, limit: { type: 'number' } } } },
  { name: 'add_followup', description: 'Add a follow-up to an approval (found by id or title).', inputSchema: { type: 'object', required: ['approval', 'text'], properties: { approval: S, text: S, date: { type: 'string', description: 'YYYY-MM-DD' }, owner: S } } },
  { name: 'complete_followup', description: 'Mark a follow-up done (by its id, from list_followups).', inputSchema: { type: 'object', required: ['followup'], properties: { followup: S } } },
  { name: 'summary', description: 'A quick picture of ledgeop for the signed-in person: counts of projects, open and overdue tasks, today’s and upcoming meetings.', inputSchema: { type: 'object', properties: {} } },
];

TOOLS.push(...NEW_TOOLS);

const OEM_PROPS = { name: S, product: { type: 'string', description: 'The item / product they supply for this tender' }, contact: { type: 'string', description: 'Contact person' }, phone: S, email: S, status: { type: 'string', enum: OEM_STATUS.map(s => s[0]), description: 'to_find, contacted, quote (quote received), authorised (authorisation / MAF received), declined' }, quote: { type: 'number', description: 'Total quoted price in rupees (worked out from qty × rate − discount when those are given)' }, qty: { type: 'number', description: 'Quantity' }, rate: { type: 'number', description: 'Rate per unit in rupees' }, discount: { type: 'number', description: 'Discount in percent' }, landing: { type: 'number', description: 'Landing cost per unit in rupees (with GST, freight)' }, notes: { type: 'string', description: 'What you found: authorisation terms, lead time, where you found them, links' } };
TOOLS.push(
  { name: 'add_oem', description: 'Save an OEM / manufacturer / authorised source you found for a tender project (shown in the project’s OEMs tab). Use it after researching where to buy or get authorisation (MAF) for what a tender needs.', inputSchema: { type: 'object', required: ['project', 'name'], properties: { project: { type: 'string', description: 'Project name, id or bid number' }, ...OEM_PROPS } } },
  { name: 'add_oems', description: 'Save several OEMs for one tender project in one go (same as add_oem, many at once). Use it after you have read the tender (get_project) and worked out, item by item, which manufacturers the bidder needs authorisation (MAF) or quotes from. Put in each OEM’s notes WHERE to get it: authorised distributor / channel partner / state-level dealer, official partner-locator or contact page, GeM seller listing, and what the tender needs from them (MAF, warranty, service centre, etc.). Never invent phone numbers or emails — leave them out unless you found them from a real source, and mention the source in notes.', inputSchema: { type: 'object', required: ['project', 'oems'], properties: { project: { type: 'string', description: 'Project name, id or bid number' }, oems: { type: 'array', maxItems: 20, items: { type: 'object', required: ['name'], properties: OEM_PROPS } } } } },
  { name: 'update_oem', description: 'Change an OEM already saved on a project (found by its name): status, contact, quote, notes.', inputSchema: { type: 'object', required: ['project', 'oem'], properties: { project: S, oem: { type: 'string', description: 'The OEM’s name as saved' }, ...OEM_PROPS, name: S } } },
);

const num0 = v => Math.max(0, Math.round(Number(v) || 0));
const lim = (a, d = 30) => Math.min(Math.max(Number(a.limit) || d, 1), 100);
const denyCheck = (r, what) => { if (r.denied && r.denied.length) throw new Error('ledgeop did not allow this for you (' + what + ').'); };
const findTask = (doc, ref) => { const r = lc(ref); if (!r) return null; const ts = doc.tasks || []; return ts.find(t => lc(t.id) === r) || ts.find(t => lc(t.title) === r) || (ts.filter(t => lc(t.title).includes(r)).length === 1 ? ts.find(t => lc(t.title).includes(r)) : null); };
const findMeeting = (doc, ref) => { const r = lc(ref); if (!r) return null; const ms = doc.meetings || []; return ms.find(m => lc(m.id) === r) || ms.find(m => lc(m.title) === r) || (ms.filter(m => lc(m.title).includes(r)).length === 1 ? ms.find(m => lc(m.title).includes(r)) : null); };
const needOne = (x, kind, ref) => { if (!x) throw new Error('I could not find exactly one ' + kind + ' matching “' + str(ref, 80) + '”. List them first and use the id.'); return x; };
const taskRow = t => ({ id: t.id, title: t.title, assignees: t.assignees, due: t.due || '', status: t.status, priority: t.priority, projectId: t.projectId || '' });
const asDoc = async user => filterDoc(await readRow('main', {}), user);

// Everything ledgeop read from the tender, so Claude can work out which OEMs it needs without the PDF: items, eligibility (vendor / OEM / either), ATC and scope conditions, deliverables.
const lst = (v, n) => (Array.isArray(v) ? v : []).slice(0, n);
function tenderForClaude(t, b) {
  const el = b.eligibility || {};
  return { bidNo: t.bidNo, title: t.title, department: t.department, closing: t.closing, estimatedValue: t.estimatedValue, overview: b.overview || t.summary || '',
    items: lst(t.items, 60), oemEligibility: lst(el.oem, 30), eitherEligibility: lst(el.either, 30), vendorEligibility: lst(el.vendor, 30), criteria: lst(t.criteria, 40).map(c => c.text || c.short),
    keyFacts: lst(b.keyFacts, 30), buyerTerms: lst(t.info, 40),
    documents: lst(t.scope, 10).map(a => ({ kind: a.kind, title: a.title, summary: a.summary, deliverables: lst(a.deliverables, 40), conditions: lst(a.conditions, 40), penalties: lst(a.penalties, 25) })) };
}

async function getProject(user, a) {
  const doc = await asDoc(user); const p = needOne(findProject(doc, a.project), 'project', a.project);
  const pl = (doc.pipelines || {})[p.pipeline] || { stages: [] };
  const b = (p.tender && p.tender.brief) || {};
  return JSON.stringify({ id: p.id, name: p.name, client: p.client, pipeline: pl.label || p.pipeline, status: p.status, value: p.value, target: p.target, owner: p.assignee, contact: p.contact, notes: p.notes,
    stages: (pl.stages || []).map(s => ({ stage: s.label, status: (p.stages && p.stages[s.id] && p.stages[s.id].status) || 'todo' })),
    oems: (p.oems || []).map(o => ({ name: o.name, product: o.product, status: o.status, contact: o.contact, phone: o.phone, email: o.email, quote: o.quote, notes: o.notes })),
    tender: p.tender ? tenderForClaude(p.tender, b) : null,
    tasks: (doc.tasks || []).filter(t => t.projectId === p.id).map(taskRow) }, null, 1);
}

async function updateProject(user, a) {
  const r = await commitAs(user, doc => {
    const p = needOne(findProject(doc, a.project), 'project', a.project);
    if (str(a.name, 200)) p.name = str(a.name, 200);
    if (a.client != null) p.client = str(a.client, 200);
    if (['pipeline', 'sanctioned', 'completed'].includes(a.status)) p.status = a.status;
    if (a.value != null) p.value = num0(a.value);
    if (a.target != null) p.target = num0(a.target);
    if (a.owner != null) p.assignee = str(a.owner, 120);
    if (a.contact != null) p.contact = str(a.contact, 200);
    if (a.notes != null) p.notes = a.replaceNotes ? str(a.notes, 4000) : str((p.notes ? p.notes + '\n' : '') + str(a.notes, 2000), 4000);
    if (a.stage) {
      const pl = (doc.pipelines || {})[p.pipeline]; const st = pl && (pl.stages || []).find(s => lc(s.label) === lc(a.stage) || lc(s.id) === lc(a.stage) || lc(s.full) === lc(a.stage));
      if (!st) throw new Error('This project’s pipeline has no stage “' + str(a.stage, 60) + '”. Stages: ' + ((pl && pl.stages) || []).map(s => s.label).join(', ') + '.');
      p.stages = p.stages || {};
      if (a.stageStatus === 'clear') delete p.stages[st.id]; else p.stages[st.id] = { status: a.stageStatus === 'in_progress' ? 'in_progress' : 'done', date: todayISO() };
    }
    p.updatedAt = todayISO();
    return p.name;
  });
  denyCheck(r, r.denied && r.denied.slice(0, 3).join(', '));
  return 'Updated the project “' + r.out + '”.';
}

async function deleteProject(user, a) {
  if (a.confirm !== true) throw new Error('Not deleted: ask the person first and call again with confirm: true.');
  const r = await commitAs(user, doc => { const p = needOne(findProject(doc, a.project), 'project', a.project); doc.projects = doc.projects.filter(x => x.id !== p.id); const n = (doc.tasks || []).filter(t => t.projectId === p.id).length; doc.tasks = (doc.tasks || []).filter(t => t.projectId !== p.id); return { name: p.name, n }; });
  denyCheck(r, 'you may not delete projects');
  return 'Deleted the project “' + r.out.name + '” and its ' + r.out.n + ' task(s).';
}

async function addOem(user, a) {
  const r = await commitAs(user, doc => {
    const p = needOne(findProject(doc, a.project), 'project', a.project);
    const o = cleanOem({ ...a, id: undefined, updatedAt: todayISO() });
    if (!o) throw new Error('The OEM needs a name.');
    p.oems = p.oems || [];
    const had = p.oems.findIndex(x => lc(x.name) === lc(o.name) && lc(x.product) === lc(o.product));
    if (had >= 0) p.oems[had] = { ...p.oems[had], ...o, id: p.oems[had].id }; else p.oems.push(o);
    p.updatedAt = todayISO();
    return { project: p.name, name: o.name, updated: had >= 0, count: p.oems.length };
  });
  denyCheck(r, 'you may not change that project');
  return (r.out.updated ? 'Updated the OEM “' : 'Saved the OEM “') + r.out.name + '” on “' + r.out.project + '” (' + r.out.count + ' OEM' + (r.out.count === 1 ? '' : 's') + ' there now). It shows in the project’s OEMs tab.';
}

async function addOems(user, a) {
  const list = Array.isArray(a.oems) ? a.oems.slice(0, 20) : [];
  if (!list.length) throw new Error('Give at least one OEM.');
  const r = await commitAs(user, doc => {
    const p = needOne(findProject(doc, a.project), 'project', a.project);
    p.oems = p.oems || []; let added = 0, updated = 0;
    for (const x of list) {
      const o = cleanOem({ ...x, id: undefined, updatedAt: todayISO() });
      if (!o) continue;
      const had = p.oems.findIndex(y => lc(y.name) === lc(o.name) && lc(y.product) === lc(o.product));
      if (had >= 0) { p.oems[had] = { ...p.oems[had], ...o, id: p.oems[had].id }; updated++; } else { p.oems.push(o); added++; }
    }
    p.updatedAt = todayISO();
    return { project: p.name, added, updated, count: p.oems.length };
  });
  denyCheck(r, 'you may not change that project');
  return 'Saved on “' + r.out.project + '”: ' + r.out.added + ' new OEM' + (r.out.added === 1 ? '' : 's') + (r.out.updated ? ', ' + r.out.updated + ' updated' : '') + ' (' + r.out.count + ' there now). They show in the project’s OEMs tab.';
}

async function updateOem(user, a) {
  const r = await commitAs(user, doc => {
    const p = needOne(findProject(doc, a.project), 'project', a.project);
    const hits = (p.oems || []).filter(x => lc(x.name) === lc(a.oem) || lc(x.name).includes(lc(a.oem)));
    const o = needOne(hits.length === 1 ? hits[0] : hits.find(x => lc(x.name) === lc(a.oem)), 'OEM', a.oem);
    const next = cleanOem({ ...o, ...Object.fromEntries(Object.entries(a).filter(([k, v]) => ['name', 'product', 'contact', 'phone', 'email', 'status', 'quote', 'qty', 'rate', 'discount', 'landing', 'notes'].includes(k) && v != null)), id: o.id, updatedAt: todayISO() });
    p.oems[p.oems.indexOf(o)] = next; p.updatedAt = todayISO();
    return { project: p.name, name: next.name };
  });
  denyCheck(r, 'you may not change that project');
  return 'Updated the OEM “' + r.out.name + '” on “' + r.out.project + '”.';
}

async function listTasks(user, a) {
  const doc = await asDoc(user); const today = todayISO(); const who = lc(a.assignee);
  let p = null; if (a.project) p = needOne(findProject(doc, a.project), 'project', a.project);
  const st = a.status || 'open';
  const rows = (doc.tasks || []).filter(t => (st === 'all' || (st === 'done') === (t.status === 'done'))
    && (!who || (t.assignees || []).some(x => lc(x).includes(who))) && (!p || t.projectId === p.id)
    && (!a.overdue || (t.status !== 'done' && t.due && t.due < today)) && (!iso(a.dueBefore) || (t.due && t.due <= iso(a.dueBefore))))
    .sort((x, y) => (x.due || '9999').localeCompare(y.due || '9999')).slice(0, lim(a)).map(taskRow);
  return rows.length ? JSON.stringify(rows, null, 1) : 'No tasks match.';
}

async function updateTask(user, a) {
  const r = await commitAs(user, doc => {
    const t = needOne(findTask(doc, a.task), 'task', a.task);
    if (str(a.title, 300)) t.title = str(a.title, 300);
    if (a.due != null) { const d = iso(a.due); const p = t.projectId && (doc.projects || []).find(x => x.id === t.projectId); const l = p ? tenderLimit(p) : ''; t.due = d && l && l >= todayISO() && d > l ? l : d; }
    if (str(a.assignee, 120)) t.assignees = [str(a.assignee, 120)];
    if (['high', 'normal', 'low'].includes(a.priority)) t.priority = a.priority;
    if (a.status === 'done') { t.status = 'done'; t.column = 'done'; t.completedAt = todayISO(); t.doneAt = new Date().toISOString(); t.doneBy = user.name; t.doneByEmail = user.email; }
    if (a.status === 'open') { t.status = 'open'; t.column = 'todo'; t.completedAt = null; t.doneAt = null; t.doneBy = null; t.doneByEmail = null; }
    return t.title + (t.due ? ' (due ' + t.due + ')' : '');
  });
  denyCheck(r, 'you may not change that task');
  return 'Updated the task “' + r.out + '”.';
}

async function deleteTask(user, a) {
  if (a.confirm !== true) throw new Error('Not deleted: ask the person first and call again with confirm: true.');
  const r = await commitAs(user, doc => { const t = needOne(findTask(doc, a.task), 'task', a.task); doc.tasks = doc.tasks.filter(x => x.id !== t.id); return t.title; });
  denyCheck(r, 'you may not delete that task');
  return 'Deleted the task “' + r.out + '”.';
}

const meetRow = m => ({ id: m.id, title: m.title, kind: m.kind || 'meet', datetime: m.datetime || '', location: m.location, attendees: m.attendees, agenda: m.agenda, summary: m.summary, done: !!m.done });
async function listMeetings(user, a) {
  const doc = await asDoc(user); const now = new Date().toISOString().slice(0, 16);
  const key = m => m.datetime || m.createdAt || '';
  let ms = (doc.meetings || []).filter(m => !a.kind || (m.kind || 'meet') === a.kind);
  if (a.upcomingOnly) ms = ms.filter(m => key(m) >= now.slice(0, 10));
  const up = ms.filter(m => key(m) >= now.slice(0, 10)).sort((x, y) => key(x).localeCompare(key(y)));
  const past = ms.filter(m => key(m) < now.slice(0, 10)).sort((x, y) => key(y).localeCompare(key(x)));
  const rows = [...up, ...past].slice(0, lim(a)).map(meetRow);
  return rows.length ? JSON.stringify(rows, null, 1) : 'No meetings or visits.';
}

async function addMeeting(user, a) {
  const title = str(a.title, 200); if (!title) throw new Error('The meeting needs a title.');
  const r = await commitAs(user, doc => {
    const p = a.project ? needOne(findProject(doc, a.project), 'project', a.project) : null;
    const m = { id: newId(), title, datetime: /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(a.datetime || '')) ? String(a.datetime) : '', location: str(a.location, 200), attendees: (Array.isArray(a.attendees) ? a.attendees : []).map(x => str(x, 120)).filter(Boolean).slice(0, 30), agenda: str(a.agenda, 2000), kind: a.kind === 'visit' ? 'visit' : 'meet', group: '', projectId: p ? p.id : '', transcript: '', summary: '', taskIds: [], done: false, completedAt: null, createdAt: todayISO(), processedAt: null };
    doc.meetings = doc.meetings || []; doc.meetings.push(m); return m;
  });
  denyCheck(r, 'you may not add meetings');
  return 'Added the ' + (r.out.kind === 'visit' ? 'visit' : 'meeting') + ' “' + title + '”' + (r.out.datetime ? ' for ' + r.out.datetime : '') + ' (id ' + r.out.id + ').';
}

async function updateMeeting(user, a) {
  const r = await commitAs(user, doc => {
    const m = needOne(findMeeting(doc, a.meeting), 'meeting', a.meeting);
    if (str(a.title, 200)) m.title = str(a.title, 200);
    if (a.datetime != null && /^(\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?)?$/.test(String(a.datetime))) m.datetime = String(a.datetime);
    if (a.location != null) m.location = str(a.location, 200);
    if (Array.isArray(a.attendees)) m.attendees = a.attendees.map(x => str(x, 120)).filter(Boolean).slice(0, 30);
    if (a.agenda != null) m.agenda = str(a.agenda, 2000);
    if (a.summary != null) m.summary = str(a.summary, 4000);
    if (typeof a.done === 'boolean') { m.done = a.done; m.completedAt = a.done ? todayISO() : null; }
    return m.title;
  });
  denyCheck(r, 'you may not change meetings');
  return 'Updated “' + r.out + '”.';
}

async function deleteMeeting(user, a) {
  if (a.confirm !== true) throw new Error('Not deleted: ask the person first and call again with confirm: true.');
  const r = await commitAs(user, doc => { const m = needOne(findMeeting(doc, a.meeting), 'meeting', a.meeting); doc.meetings = doc.meetings.filter(x => x.id !== m.id); return m.title; });
  denyCheck(r, 'you may not delete meetings');
  return 'Deleted “' + r.out + '”.';
}

async function listPeople(user, a) {
  const doc = await asDoc(user); const q = lc(a.query);
  const rows = (doc.people || []).filter(p => !q || [p.name, p.role, p.email, p.note].some(x => lc(x).includes(q))).slice(0, lim(a)).map(p => ({ id: p.id, name: p.name, phone: p.phone, email: p.email, role: p.role, note: p.note }));
  return rows.length ? JSON.stringify(rows, null, 1) : 'No contacts match.';
}

async function addPerson(user, a) {
  const name = str(a.name, 120); if (!name) throw new Error('The contact needs a name.');
  const r = await commitAs(user, doc => {
    doc.people = doc.people || [];
    if (doc.people.some(p => lc(p.name) === lc(name) && (!a.phone || String(p.phone || '').replace(/\D/g, '') === String(a.phone).replace(/\D/g, '')))) throw new Error('There is already a contact called “' + name + '”.');
    doc.people.push({ id: newId(), name, phone: String(a.phone || '').replace(/[^\d+]/g, ''), email: str(a.email, 160), role: str(a.role, 120), note: str(a.note, 600) });
  });
  denyCheck(r, 'you may not add contacts');
  return 'Added the contact “' + name + '”.';
}

async function listTeam(user) {
  const doc = await asDoc(user);
  const t = doc.team || doc.users || [];
  if (Array.isArray(t) && t.length) return JSON.stringify(t.map(u => ({ name: u.name, role: u.role, reportsTo: u.reportsTo || u.manager || '' })), null, 1);
  const names = [...new Set((doc.tasks || []).flatMap(x => x.assignees || []).concat((doc.projects || []).map(p => p.assignee).filter(Boolean)))];
  return names.length ? 'People seen on tasks and projects: ' + names.join(', ') : 'No team information is visible to you.';
}

const fuRows = doc => (doc.approvals || []).flatMap(ap => (ap.followups || []).filter(f => !f.done).map(f => ({ id: f.id, approval: ap.title, approvalId: ap.id, text: f.text, date: f.date || '', owners: (f.owners && f.owners.length ? f.owners : [f.owner || ap.owner]).filter(Boolean) })));
async function listFollowups(user, a) {
  const doc = await asDoc(user); const o = lc(a.owner);
  const rows = fuRows(doc).filter(f => !o || f.owners.some(x => lc(x).includes(o))).sort((x, y) => (x.date || '9999').localeCompare(y.date || '9999')).slice(0, lim(a));
  return rows.length ? JSON.stringify(rows, null, 1) : 'No open follow-ups.';
}
async function addFollowup(user, a) {
  const text = str(a.text, 300); if (!text) throw new Error('The follow-up needs some text.');
  const r = await commitAs(user, doc => {
    const ref = lc(a.approval); const aps = doc.approvals || [];
    const ap = needOne(aps.find(x => lc(x.id) === ref) || aps.find(x => lc(x.title) === ref) || (aps.filter(x => lc(x.title).includes(ref)).length === 1 ? aps.find(x => lc(x.title).includes(ref)) : null), 'approval', a.approval);
    ap.followups = ap.followups || []; ap.followups.push({ id: newId(), text, date: iso(a.date), owner: str(a.owner, 120) || user.name, owners: [str(a.owner, 120) || user.name], done: false });
    return ap.title;
  });
  denyCheck(r, 'you may not change approvals');
  return 'Added the follow-up to “' + r.out + '”.';
}
async function completeFollowup(user, a) {
  const r = await commitAs(user, doc => {
    for (const ap of doc.approvals || []) { const f = (ap.followups || []).find(x => lc(x.id) === lc(a.followup)); if (f) { f.done = true; f.doneAt = todayISO(); return f.text; } }
    throw new Error('No follow-up with that id. Use list_followups.');
  });
  denyCheck(r, 'you may not change approvals');
  return 'Marked the follow-up done: ' + r.out;
}

async function summary(user) {
  const doc = await asDoc(user); const today = todayISO();
  const open = (doc.tasks || []).filter(t => t.status !== 'done'); const mine = open.filter(t => (t.assignees || []).some(x => lc(x) === lc(user.name)));
  const key = m => (m.datetime || '').slice(0, 10);
  return JSON.stringify({ you: user.name, projects: (doc.projects || []).length, activeProjects: (doc.projects || []).filter(p => p.status !== 'completed').length,
    openTasks: open.length, overdueTasks: open.filter(t => t.due && t.due < today).length, yourOpenTasks: mine.length, yourOverdue: mine.filter(t => t.due && t.due < today).length,
    meetingsToday: (doc.meetings || []).filter(m => key(m) === today).map(m => m.title), upcomingMeetings: (doc.meetings || []).filter(m => key(m) > today).length, openFollowups: fuRows(doc).length }, null, 1);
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
  const MORE = { add_oem: addOem, add_oems: addOems, update_oem: updateOem, get_project: getProject, update_project: updateProject, delete_project: deleteProject, list_tasks: listTasks, update_task: updateTask, delete_task: deleteTask, list_meetings: listMeetings, add_meeting: addMeeting, update_meeting: updateMeeting, delete_meeting: deleteMeeting, list_people: listPeople, add_person: addPerson, list_team: listTeam, list_followups: listFollowups, add_followup: addFollowup, complete_followup: completeFollowup, summary };
  if (MORE[name]) return MORE[name](user, a);
  throw new Error('Unknown tool ' + name);
}
