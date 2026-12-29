// What Claude can do in ledgeop through the connector. Every change goes through the same permission check as the app itself
// (applyPatch, as the signed-in user), so Claude can never do more than that person can.
import crypto from 'node:crypto';
import { loadAccess } from '../gate.js';
import { readRow, writeRow, withLock } from '../store.js';
import { applyPatch, filterDoc } from '../access.js';
import { makePatch, isEmptyPatch } from '../../shared/patch.js';
import { cleanTender, CRITERIA_KINDS } from '../../shared/tender.js';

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
    description: 'Add a GeM tender to ledgeop as a project in the GeM Tenders pipeline, with its full tender brief (eligibility for vendor / OEM, marks, document mismatches, scope). If a project with the same bid number already exists its tender details are updated instead. Also creates the task "Submit the bid" due 2 days before the closing date. Fill in everything you know from the tender documents; leave out what they do not say.',
    inputSchema: { type: 'object', required: ['name'], properties: {
      name: { type: 'string', description: 'Project name, e.g. "Smart Class Labs — Korba 30 hostels"' },
      bidNo: { type: 'string', description: 'GeM bid number, e.g. GEM/2026/B/8405830' },
      department: { type: 'string', description: 'Buyer: ministry / department / office' },
      closing: { type: 'string', description: 'Bid end date, YYYY-MM-DD' },
      estimatedValue: { type: 'number', description: 'Estimated bid value in rupees as a plain number' },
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
    name: 'list_projects',
    description: 'List projects in ledgeop (name, client, pipeline, status, bid number, closing date, open tasks). Use it to check whether a tender is already there.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Part of a name, client or bid number' }, limit: { type: 'number' } } },
  },
  {
    name: 'add_task',
    description: 'Add a task in ledgeop, optionally on a project (by name, id or bid number). For a tender project the due date is kept at least 2 days before the bid closes.',
    inputSchema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, project: { type: 'string' }, due: { type: 'string', description: 'YYYY-MM-DD' }, assignee: { type: 'string', description: 'Person name; default is you' }, priority: { type: 'string', enum: ['high', 'normal', 'low'] } } },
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
    brief: { overview: a.overview, keyFacts: a.keyFacts, eligibility: a.eligibility, marks: a.marks, conflicts: a.conflicts, missing: a.missing, nextSteps: a.nextSteps },
  });
  if (!tender) throw new Error('There was nothing about the tender to save.');
  const r = await commitAs(user, doc => {
    if (!doc.pipelines || !doc.pipelines.gem) throw new Error('There is no GeM Tenders pipeline in ledgeop.');
    const bid = lc(a.bidNo);
    const had = bid && (doc.projects || []).find(p => p.tender && lc(p.tender.bidNo) === bid);
    if (had) { had.tender = tender; had.updatedAt = todayISO(); return { id: had.id, created: false, task: null }; }
    const id = newId();
    const proj = { id, pipeline: 'gem', name, client: tender.department, firm: '', firms: [], value: tender.estimatedValue || 0, target: 0, status: 'pipeline', contact: '', assignee: user.name, members: [], requests: [], docs: '', docsAt: '', docsBy: '', steps: [], nextStep: '', nextDue: '', notes: [tender.bidNo && 'Bid no: ' + tender.bidNo, tender.summary].filter(Boolean).join('\n'), stages: {}, createdAt: todayISO(), updatedAt: todayISO(), tender };
    doc.projects.push(proj);
    let due = tenderLimit(proj);
    if (!due || due < todayISO()) due = '';
    const t = mkTask(user, { title: 'Submit the bid on GeM' + (tender.bidNo ? ' (' + tender.bidNo + ')' : ''), projectId: id, pipeline: 'gem', due, order: (doc.tasks || []).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1 });
    doc.tasks.push(t);
    return { id, created: true, task: t.title, due };
  });
  if (r.denied && r.denied.length) throw new Error('ledgeop did not allow this change for you (' + r.denied.slice(0, 3).join(', ') + ').');
  return r.out.created
    ? 'Added the project “' + name + '” to the GeM Tenders pipeline (id ' + r.out.id + ')' + (r.out.due ? ', with the task “' + r.out.task + '” due ' + r.out.due + '.' : '.')
    : 'A project with bid number ' + a.bidNo + ' already existed (id ' + r.out.id + '); its tender details were updated.';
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

export async function callTool(user, name, args) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'add_tender_project') return addTender(user, a);
  if (name === 'list_projects') return listProjects(user, a);
  if (name === 'add_task') return addTask(user, a);
  throw new Error('Unknown tool ' + name);
}
