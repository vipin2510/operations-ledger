// Data model: pipelines, normalizers, health. Pure functions — no DOM, no globals.
import { cleanOems } from '../../../shared/oem.js';
import { cleanTender } from '../../../shared/tender.js';
import { today, isValidISO, newId, daysSince, slugify, toLocalISO } from './format.js';

export const STALE_DAYS = 14;
export const STATUSES = ['pipeline', 'sanctioned', 'completed'];
export const STATUS_LABEL = { pipeline: 'In Pipeline', sanctioned: 'Sanctioned', completed: 'Completed' };
export const DEFAULT_SECTION_KEYS = ['ai', 'gem', 'training'];

export const DEFAULT_PIPELINES = {
  ai: {
    label: 'AI Solutions',
    icon: 'building',
    stages: [
      { id: 'lead', label: 'Lead', full: 'Lead Identified' },
      { id: 'meeting', label: 'Meeting', full: 'Initial Meeting / Discussion' },
      { id: 'proposal', label: 'Proposal', full: 'Proposal / Quotation Sent' },
      { id: 'followup', label: 'Follow-up', full: 'Follow-up & Negotiation' },
      { id: 'approved', label: 'PO', full: 'Approved / Purchase Order Received' },
      { id: 'delivered', label: 'Delivered', full: 'Delivered & Installed' },
      { id: 'paid', label: 'Paid', full: 'Payment Received' },
    ],
    examples: [
      'SECR Raipur — AI Modules',
      'CG Forest Dept — AI Command Suite',
      'CG Mandi Board — Sachiv Bot Pilot',
      'IT&E Dept — Chhattisgarh Data Labs',
    ],
  },
  gem: {
    label: 'GeM Tenders',
    icon: 'tree',
    stages: [
      { id: 'tender', label: 'Tender', full: 'Tender Identified' },
      { id: 'docs', label: 'Docs', full: 'Paperwork Prepared' },
      { id: 'submitted', label: 'Bid', full: 'Bid Submitted on GeM' },
      { id: 'wo', label: 'Work Order', full: 'Work Order Received' },
      { id: 'supply', label: 'Supply', full: 'Supply Completed' },
      { id: 'paid', label: 'Payment In', full: 'Payment Received' },
      { id: 'reconciled', label: 'Reconcile', full: 'Accounts Reconciled' },
      { id: 'suppliers_paid', label: 'Suppliers', full: 'Suppliers Paid' },
    ],
    examples: [
      'Forest Dept — Field Equipment Supply',
      'Forest Dept — Office Furniture Tender',
      'Forest Dept — IT Hardware Supply',
    ],
  },
  training: {
    label: 'Training Dept',
    icon: 'cap',
    stages: [
      { id: 'lead', label: 'Lead', full: 'Inquiry / Opportunity Identified' },
      { id: 'scoping', label: 'Scoping', full: 'Needs Assessment & Audience Mapping' },
      { id: 'proposal', label: 'Proposal', full: 'Curriculum & Quotation Sent' },
      { id: 'confirmed', label: 'Confirmed', full: 'Approved / Booked' },
      { id: 'setup', label: 'Batch Setup', full: 'Schedule, Materials & Trainers Ready' },
      { id: 'delivered', label: 'Delivered', full: 'Training Sessions Conducted' },
      { id: 'certified', label: 'Certified', full: 'Certificates Issued' },
      { id: 'paid', label: 'Paid', full: 'Payment Received' },
    ],
    examples: [
      'Bilaspur District Court — AI Training',
      'CG Data Labs — ITI Centers Rollout',
      'Forest Dept — Officer AI Training',
    ],
  },
};

export const STAGE_TEMPLATES = {
  ai: DEFAULT_PIPELINES.ai.stages,
  gem: DEFAULT_PIPELINES.gem.stages,
  training: DEFAULT_PIPELINES.training.stages,
  generic: [
    { id: 'lead', label: 'Lead', full: 'Lead Identified' },
    { id: 'discuss', label: 'Discuss', full: 'Discussion / Meeting' },
    { id: 'proposal', label: 'Proposal', full: 'Proposal Sent' },
    { id: 'approved', label: 'Approved', full: 'Approved / Confirmed' },
    { id: 'delivered', label: 'Delivered', full: 'Delivered' },
    { id: 'paid', label: 'Paid', full: 'Payment Received' },
  ],
};

export const TEAM_DEFAULTS = ['Divij ji', 'Aman ji', 'Shubham Rajput ji', 'Eshmeet ji', 'Dharmendra ji', 'Brother (CA)', 'Father'];
export const FIRM_DEFAULTS = ['Cerebro Tech AI Pvt Ltd', 'Bhawin Services LLP', 'R K Innovations Pvt Ltd', 'Bhagi Lakshmi Traders', 'Salasar Balaji Constructions', 'Navarang', 'Mahamaya Foods'];

export const clonePipelines = src => JSON.parse(JSON.stringify(src));
export const isPipeline = (pipelines, k) => !!(k && pipelines && Object.prototype.hasOwnProperty.call(pipelines, k));

const str = x => (x == null ? '' : String(x));

/* ── projects ── */
export function normalizeStep(raw) {
  raw = raw || {};
  return {
    id: String(raw.id || '').trim() || newId(),
    text: String(raw.text || '').trim(),
    assignee: String(raw.assignee || '').trim(),
    due: isValidISO(raw.due) ? raw.due : '',
    done: raw.done === true,
    doneAt: raw.doneAt ? String(raw.doneAt) : null,
  };
}
export const firstOpenStep = p => (p.steps || []).find(s => !s.done) || null;
// Keep nextStep/nextDue (used by the dashboard) in sync with the first open step. Mutates p.
export function syncPrimaryStep(p) {
  const open = firstOpenStep(p);
  p.nextStep = open ? open.text : '';
  p.nextDue = open ? (open.due || '') : '';
}

// Work is tasks only. A project's tasks are the open ones linked by projectId; the "next" one is the soonest due
// (undated last, then board order).
export const projectTasks = (doc, projectId) => (doc.tasks || []).filter(t => t.projectId === projectId && t.status !== 'done')
  .sort((a, b) => (a.due || '9999-99-99').localeCompare(b.due || '9999-99-99') || (a.order || 0) - (b.order || 0));
export const nextTask = (doc, projectId) => projectTasks(doc, projectId)[0] || null;

export function normalizeProject(raw, pipelines) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pipeline = isPipeline(pipelines, raw.pipeline) ? raw.pipeline : null;
  if (!pipeline) return null; // unknown pipeline → drop (can't render it safely)

  const stageIds = new Set(pipelines[pipeline].stages.map(s => s.id));
  const stages = {};
  if (raw.stages && typeof raw.stages === 'object' && !Array.isArray(raw.stages)) {
    for (const [k, v] of Object.entries(raw.stages)) {
      if (!stageIds.has(k) || !v || typeof v !== 'object') continue;
      const status = (v.status === 'done' || v.status === 'in_progress') ? v.status : null;
      if (!status) continue;
      stages[k] = { status, date: isValidISO(v.date) ? v.date : today() };
    }
  }

  const firms = Array.isArray(raw.firms)
    ? raw.firms.map(f => ({ firm: String(f && f.firm || '').trim(), value: (Number(f && f.value) >= 0 ? Number(f.value) : 0) })).filter(f => f.firm || f.value)
    : [];
  const num = Number(raw.value);
  const value = firms.length ? firms.reduce((s, f) => s + (Number(f.value) || 0), 0) : (Number.isFinite(num) && num >= 0 ? num : 0);
  const created = isValidISO(raw.createdAt) ? raw.createdAt : today();
  let steps = Array.isArray(raw.steps) ? raw.steps.map(normalizeStep).filter(s => s.text) : [];
  // Legacy migration: a single nextStep becomes the first (open) step.
  if (!steps.length && str(raw.nextStep).trim()) {
    steps = [normalizeStep({ text: str(raw.nextStep), assignee: str(raw.assignee), due: raw.nextDue })];
  }
  const proj = {
    id: str(raw.id).trim() || newId(),
    pipeline,
    name: str(raw.name).trim() || 'Untitled Project',
    client: str(raw.client),
    firm: firms.length ? firms[0].firm : str(raw.firm),
    firms,
    value,
    target: Number(raw.target) > 0 ? Math.round(Number(raw.target)) : 0,   // what we're aiming to win from this project (₹)
    status: STATUSES.includes(raw.status) ? raw.status : 'pipeline',
    contact: str(raw.contact),
    assignee: str(raw.assignee),
    members: [...new Set((Array.isArray(raw.members) ? raw.members : []).map(x => str(x).trim()).filter(Boolean))].slice(0, 30),   // everyone working on it (besides the owner)
    requests: (Array.isArray(raw.requests) ? raw.requests : []).filter(r => r && typeof r === 'object' && str(r.name).trim()).map(r => ({ id: str(r.id) || newId(), name: str(r.name).trim(), by: str(r.by), byName: str(r.byName), at: str(r.at) })).slice(0, 20),   // asks to add someone ranked above the asker
    docs: str(raw.docs).slice(0, 60000), docsAt: str(raw.docsAt), docsBy: str(raw.docsBy),
    steps,
    nextStep: str(raw.nextStep),
    nextDue: isValidISO(raw.nextDue) ? raw.nextDue : '',
    notes: str(raw.notes),
    oems: cleanOems(raw.oems),                             // the manufacturers this tender depends on, and where each one stands
    stages,
    createdAt: created,
    updatedAt: isValidISO(raw.updatedAt) ? raw.updatedAt : created,
  };
  const tn = cleanTender(raw.tender);
  if (tn) proj.tender = tn;
  syncPrimaryStep(proj);
  return proj;
}

/* ── other entities ── */
export function sanitizePipelines(raw, exact = false) {
  const out = exact ? {} : clonePipelines(DEFAULT_PIPELINES);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      if (!k || !v || typeof v !== 'object') continue;
      const stages = Array.isArray(v.stages)
        ? v.stages.filter(s => s && s.id != null).map(s => ({
          id: String(s.id), label: String(s.label || s.id), full: String(s.full || s.label || s.id),
        }))
        : [];
      if (!stages.length) continue;
      out[k] = {
        label: String(v.label || k),
        icon: ['building', 'tree', 'cap'].includes(v.icon) ? v.icon : 'building',
        stages,
        examples: Array.isArray(v.examples) ? v.examples.slice(0, 6).map(String) : [],
      };
    }
  }
  return out;
}
export function normalizeTargets(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) out[k] = n;
    }
  }
  return out;
}
export function normalizeTask(raw, pipelines = DEFAULT_PIPELINES) {
  if (!raw || typeof raw !== 'object') return null;
  const title = str(raw.title).trim();
  if (!title) return null;
  const created = isValidISO(raw.createdAt) ? raw.createdAt : today();
  const assignees = Array.isArray(raw.assignees)
    ? [...new Set(raw.assignees.map(str).map(s => s.trim()).filter(Boolean))]
    : (str(raw.assignee).trim() ? [str(raw.assignee).trim()] : []);
  const ordNum = Number(raw.order);
  return {
    id: str(raw.id).trim() || newId(),
    title: title.slice(0, 300),
    assignees,
    priority: ['high', 'normal', 'low'].includes(raw.priority) ? raw.priority : 'normal',
    order: Number.isFinite(ordNum) ? ordNum : 0,
    projectId: str(raw.projectId) || null,
    pipeline: isPipeline(pipelines, raw.pipeline) ? raw.pipeline : null,
    due: isValidISO(raw.due) ? raw.due : '',
    status: raw.status === 'done' ? 'done' : 'open',
    column: raw.status === 'done' ? 'done' : colOf(raw.column),
    createdBy: raw.createdBy ? str(raw.createdBy) : undefined,
    createdByName: raw.createdByName ? str(raw.createdByName).slice(0, 120) : undefined,   // the task's owner (who created it)
    comments: Array.isArray(raw.comments) ? raw.comments : undefined,
    timeLogs: Array.isArray(raw.timeLogs) ? raw.timeLogs : undefined,
    source: ['manual', 'project', 'meeting'].includes(raw.source) ? raw.source : 'manual',
    mkind: raw.mkind === 'meet' || raw.mkind === 'visit' ? raw.mkind : undefined,      // a follow-up of a meeting group or a visit group (shows a Meet / Visit badge)
    mgroup: str(raw.mgroup).trim().slice(0, 80) || undefined,
    createdAt: created,
    completedAt: isValidISO(raw.completedAt) ? raw.completedAt : null,
    delayReason: str(raw.delayReason) || null,
    notifiedAt: raw.notifiedAt ? str(raw.notifiedAt) : null,
    // Stamped by the server (it can't be forged from the browser): who opened the task and when, who finished it and when, and the done/reopen trail.
    seen: Array.isArray(raw.seen) ? raw.seen.filter(s => s && s.email && s.at).slice(0, 50) : [],
    doneAt: raw.doneAt ? str(raw.doneAt) : null,
    doneBy: raw.doneBy ? str(raw.doneBy).slice(0, 120) : null,
    doneByEmail: raw.doneByEmail ? str(raw.doneByEmail) : null,
    history: Array.isArray(raw.history) ? raw.history.slice(-30) : [],
  };
}
const lcn = s => String(s || '').trim().toLowerCase();
// Finish / reopen a task the same way everywhere (board, list, dashboard, matrix, chatbot). The server re-stamps who + exactly when.
export function markDone(t, me) {
  t.status = 'done'; t.column = 'done'; t.completedAt = today();
  t.doneAt = new Date().toISOString(); t.doneBy = (me && me.name) || null; t.doneByEmail = (me && me.email) || null;
}
export function markOpen(t) { t.status = 'open'; t.completedAt = null; t.delayReason = null; t.doneAt = null; t.doneBy = null; t.doneByEmail = null; }
export const isAssignee = (t, me) => !!me && !!lcn(me.name) && (t.assignees || []).some(a => lcn(a) === lcn(me.name));
// The assignee's name -> the entry saying when they opened the task (matched on the team list by name or e-mail).
export function seenOf(t, name, team) {
  const who = (team || []).find(x => lcn(x.name) === lcn(name));
  return (t.seen || []).find(s => lcn(s.name) === lcn(name) || (who && who.email && lcn(s.email) === lcn(who.email))) || null;
}
// Board lanes: To do, Doing, On hold. Finished tasks aren't a lane — they go to the small "Done" dump under the board.
// A finished task is always 'done'; otherwise its saved lane (default To do). The old 'review' lane is now 'hold'.
export const BOARD_COLUMNS = [
  { id: 'todo', label: 'To do' }, { id: 'doing', label: 'Doing' }, { id: 'hold', label: 'On hold' },
];
function colOf(c) { return c === 'review' ? 'hold' : (['todo', 'doing', 'hold'].includes(c) ? c : 'todo'); }
export const taskColumn = t => (t.status === 'done' ? 'done' : colOf(t.column));
export function normalizeMeeting(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = str(raw.title).trim();
  if (!title) return null;
  return {
    id: str(raw.id).trim() || newId(),
    title: title.slice(0, 200),
    datetime: str(raw.datetime),
    location: str(raw.location),
    attendees: Array.isArray(raw.attendees) ? [...new Set(raw.attendees.map(str).map(s => s.trim()).filter(Boolean))] : [],
    agenda: str(raw.agenda),
    kind: raw.kind === 'visit' ? 'visit' : 'meet',          // a meeting, or a visit to a place (its "attendees" are the people to meet there)
    group: str(raw.group).trim().slice(0, 80),              // meetings / visits with the same group name stack together and share follow-up tasks
    projectId: str(raw.projectId),                         // what the meeting is about (optional): its action items follow that project's tender deadline
    transcript: str(raw.transcript),
    summary: str(raw.summary),
    taskIds: Array.isArray(raw.taskIds) ? raw.taskIds.map(str) : [],
    done: raw.done === true,
    completedAt: isValidISO(raw.completedAt) ? raw.completedAt : null,
    createdAt: isValidISO(raw.createdAt) ? raw.createdAt : today(),
    processedAt: raw.processedAt ? str(raw.processedAt) : null,
  };
}
/* ── tender deadline: whoever is given work on a tender must finish 2 days before it closes ── */
export const TENDER_LEAD_DAYS = 2;
// The last day work on this project may be due: the tender's closing date minus 2 days ('' if the project has no tender date).
export function tenderLimit(project) {
  const c = project && project.tender && project.tender.closing;
  if (!isValidISO(c)) return '';
  const d = new Date(c + 'T12:00:00'); d.setDate(d.getDate() - TENDER_LEAD_DAYS);
  return toLocalISO(d);
}
// → { date, moved, limit }: a later (or missing, when `fill`) date is pulled back to the limit. A limit already in the past is left alone.
export function clampToTender(project, date, fill = true) {
  const limit = tenderLimit(project);
  const d = isValidISO(date) ? date : '';
  if (!limit || limit < today()) return { date: d, moved: false, limit };
  if ((!d && fill) || (d && d > limit)) return { date: limit, moved: true, limit };
  return { date: d, moved: false, limit };
}
/* ── approvals & certificates: GeM verification, STQC certificate, copyright… a separate follow-up tracker ── */
export const APPROVAL_KINDS = [
  { id: 'gem', label: 'GeM verification' }, { id: 'stqc', label: 'STQC certificate' },
  { id: 'copyright', label: 'Copyright' }, { id: 'company', label: 'New company' }, { id: 'other', label: 'Other' },
];
// Where the file is right now. "query" = the department came back with an objection / asked for something more.
export const APPROVAL_STAGES = [
  { id: 'prep', label: 'Preparing papers' }, { id: 'submitted', label: 'Submitted' }, { id: 'review', label: 'Under review' },
  { id: 'query', label: 'Query raised' }, { id: 'done', label: 'Granted' }, { id: 'dropped', label: 'Dropped' },
];
export const kindLabel = a => (a.kind === 'other' && a.kindLabel ? a.kindLabel : (APPROVAL_KINDS.find(k => k.id === a.kind) || APPROVAL_KINDS[APPROVAL_KINDS.length - 1]).label);
export const stageLabel = id => (APPROVAL_STAGES.find(x => x.id === id) || APPROVAL_STAGES[0]).label;
// The documents each office usually asks for. A new chain starts with one follow-up per document ("Get <document>") to date and hand out;
// every office asks slightly different papers, so these are suggestions, not the official list.
export const PAPER_TEMPLATES = {
  gem: ['Company registration / incorporation certificate', 'PAN card', 'GST registration', 'Udyam (MSME) certificate', 'Product catalogue / datasheet', 'OEM authorisation or self-declaration', 'Test report / compliance certificate', 'Cancelled cheque / bank details'],
  stqc: ['Application form', 'Product / software description document', 'Architecture & design document', 'User manual', 'Source code or build for testing', 'Test cases & results', 'Company registration proof', 'Authorised signatory letter', 'Fee payment proof'],
  copyright: ['Application form (Form XIV)', 'Copies of the work / source code extract', 'Author details and ID proof', 'No-objection from the author(s) / employer', 'Statement of originality', 'Fee payment proof', 'Power of attorney / authorisation'],
  company: ['Name approval — 2-3 proposed company names', 'PAN card and Aadhaar of every director', 'Digital Signature Certificate (DSC) for each director', 'Director Identification Number (DIN) — new or existing', 'Passport-size photographs of directors', 'Address proof of directors (bank statement / utility bill)', 'Registered office proof (rent agreement / sale deed)', 'NOC from the owner of the office', 'Latest electricity / utility bill of the office', 'Memorandum & Articles of Association (MOA / AOA) drafts', 'Subscriber / shareholder details and share split', 'Incorporation filing (SPICe+) with the Registrar of Companies', 'Certificate of Incorporation, company PAN and TAN', 'Company bank account opening', 'GST registration', 'Udyam (MSME) registration', 'Startup India (DPIIT) recognition, if you want it'],
  other: [],
};
const isoOnly = v => (isValidISO(v) ? v : '');
// The follow-ups of a chain, each with its own date and (optionally) its own person. Older items had one "next follow-up"
// (nextDate / nextAction) and impediments: they read as follow-ups with the same ids the server gives them.
// A follow-up can be with several people: "owners" is the list; "owner" stays as the first of them (older saved data has only that).
const ownersFin = f => {
  const raw = Array.isArray(f.owners) ? f.owners : (f.owner ? [f.owner] : []);
  const seen = new Set();
  const o = raw.map(x => str(x).trim().slice(0, 120)).filter(x => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 8);
  return { ...f, owners: o, owner: o[0] || '' };
};
export const followupOwners = (f, a) => (f.owners && f.owners.length ? f.owners : (a && a.owner ? [a.owner] : []));
export const normalizeFollowups = raw => normalizeFollowupsRaw(raw).map(ownersFin);
function normalizeFollowupsRaw(raw) {
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  // The old "documents needed" rows are follow-ups too: "Get <document>", due date and person kept, done once the paper was in hand.
  const fromPapers = have => list(raw.papers).map((p, i) => ({ id: 'fu_' + (str(p.id).trim() || 'p' + i), name: str(p.name).trim().slice(0, 160), date: isoOnly(p.due), owner: str(p.who).trim().slice(0, 120), done: p.state === 'have' || p.state === 'submitted', doneAt: '', doneBy: '' }))
    .filter(f => f.name && !have.has(f.id)).map(({ name, ...f }) => ({ ...f, text: ('Get ' + name).slice(0, 300) }));
  if (Array.isArray(raw.followups)) {
    const base = list(raw.followups).map(f => {
      const date = isoOnly(f.date);
      return { id: str(f.id).trim() || newId(), text: str(f.text).trim().slice(0, 300) || (date ? 'Follow up' : ''), date, owners: f.owners, owner: str(f.owner).trim().slice(0, 120), done: !!f.done, doneAt: str(f.doneAt), doneBy: str(f.doneBy) };
    }).filter(f => f.text).slice(0, 60);
    return [...base, ...fromPapers(new Set(base.map(f => f.id)))].slice(0, 100);
  }
  const out = [];
  if (isoOnly(raw.nextDate) || str(raw.nextAction).trim()) out.push({ id: 'fu_' + str(raw.id).trim() + '_n', text: str(raw.nextAction).trim().slice(0, 300) || 'Follow up', date: isoOnly(raw.nextDate), owner: '', done: false, doneAt: '', doneBy: '' });
  for (const b of list(raw.blockers)) {
    const text = str(b.text).trim();
    if (text) out.push({ id: 'fu_' + str(b.id).trim(), text: (text + (str(b.with).trim() ? ' — with ' + str(b.with).trim() : '')).slice(0, 300), date: '', owner: str(b.owner).trim().slice(0, 120), done: !!b.resolvedAt, doneAt: isoOnly(b.resolvedAt), doneBy: '' });
  }
  return [...out, ...fromPapers(new Set(out.map(f => f.id)))].slice(0, 100);
}
export function normalizeApproval(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = str(raw.title).trim();
  if (!title) return null;
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  return {
    id: str(raw.id).trim() || newId(),
    title: title.slice(0, 200),
    kind: APPROVAL_KINDS.some(k => k.id === raw.kind) ? raw.kind : 'other',
    kindLabel: str(raw.kindLabel).trim().slice(0, 60),
    authority: str(raw.authority).trim().slice(0, 120),     // who has to grant it: STQC, GeM, Copyright Office…
    refNo: str(raw.refNo).trim().slice(0, 80),              // application / diary / file number
    projectId: str(raw.projectId),                          // the project or product it is for (optional)
    owner: str(raw.owner).trim().slice(0, 120),             // who has been given the responsibility
    helpers: Array.isArray(raw.helpers) ? raw.helpers.map(x => str(x).trim()).filter(Boolean).slice(0, 10) : [],
    stage: APPROVAL_STAGES.some(x => x.id === raw.stage) ? raw.stage : 'prep',
    followups: normalizeFollowups(raw),                     // the chain: parallel follow-ups, each with its own date and person
    lastFollowUp: isoOnly(raw.lastFollowUp),
    comments: Array.isArray(raw.comments) ? raw.comments : [],       // the follow-up log (the server stamps who + when)
    // Stamped by the server:
    stageAt: raw.stageAt ? str(raw.stageAt) : null, stageBy: str(raw.stageBy),
    history: Array.isArray(raw.history) ? raw.history.slice(-30) : [],
    doneAt: raw.doneAt ? str(raw.doneAt) : null,
    createdBy: raw.createdBy ? str(raw.createdBy) : undefined, createdByName: raw.createdByName ? str(raw.createdByName) : undefined,
    createdAt: isoOnly(raw.createdAt) || today(),
  };
}
const approvalOpen = a => a.stage !== 'done' && a.stage !== 'dropped';
export const isActiveApproval = approvalOpen;
// What needs attention on one chain: follow-ups that are late. "next" is the nearest open follow-up that has a date.
export function approvalHealth(a, now = new Date()) {
  const day = toLocalISO(now);
  const active = approvalOpen(a);
  const open = (a.followups || []).filter(f => !f.done);
  const overdue = active ? open.filter(f => f.date && f.date < day) : [];
  const dueToday = active ? open.filter(f => f.date === day) : [];
  const next = open.filter(f => f.date).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))[0] || null;
  return { active, open, overdue, dueToday, next,
    followOverdue: overdue.length > 0, followToday: dueToday.length > 0,
    noFollowUp: active && open.length === 0, allDone: active && (a.followups || []).length > 0 && open.length === 0,
    attention: overdue.length > 0 };
}
export function normalizePerson(raw) {
  if (typeof raw === 'string') raw = { name: raw };
  raw = raw || {};
  return {
    id: String(raw.id || '').trim() || newId(),
    name: String(raw.name || '').trim(),
    phone: String(raw.phone || '').replace(/[^\d+]/g, ''),
    email: String(raw.email || '').trim(),
    role: String(raw.role || '').trim(),
    note: String(raw.note || '').trim(),
  };
}
export function dedupePeople(arr) {
  const seen = new Set(); const out = [];
  arr.map(normalizePerson).forEach(p => {
    if (!p.name) return;
    const k = p.name.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k); out.push(p);
  });
  return out;
}

/* The whole ledger is one document. A bare array (v1) is read as { projects: [...] }. */
// `exact`: the pipelines in `raw` are the complete list for this person (the server already hid the ones they may not see), so don't add the built-in ones back.
export function normalizeDoc(raw, { exact = false } = {}) {
  const doc = Array.isArray(raw) ? { projects: raw } : (raw && typeof raw === 'object' ? raw : {});
  const pipelines = sanitizePipelines(doc.pipelines, exact && !!doc.pipelines && typeof doc.pipelines === 'object' && !Array.isArray(doc.pipelines));
  const dedupe = (arr, fn) => {
    const seen = new Set();
    return (Array.isArray(arr) ? arr : []).map(fn).filter(x => x && !seen.has(x.id) && seen.add(x.id));
  };
  return {
    v: 2,
    pipelines,
    projects: dedupe(doc.projects, p => normalizeProject(p, pipelines)),
    targets: normalizeTargets(doc.targets),
    tasks: dedupe(doc.tasks, t => normalizeTask(t, pipelines)),
    meetings: dedupe(doc.meetings, normalizeMeeting),
    approvals: dedupe(doc.approvals, normalizeApproval),
    people: dedupePeople(Array.isArray(doc.people) ? doc.people : []),
  };
}
export const emptyDoc = () => normalizeDoc({});

/* ── health ── */
export function getHealth(project, pipelines) {
  const def = pipelines[project && project.pipeline];
  if (!def) {
    return { lastDoneIdx: -1, activeIdx: 0, missedSet: new Set(), isComplete: false, idleDays: null, isStale: false, activeStage: null, progressPct: 0 };
  }
  const stages = def.stages;
  const st = project.stages || {};
  let lastDoneIdx = -1;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (st[stages[i].id]?.status === 'done') { lastDoneIdx = i; break; }
  }
  const missedSet = new Set();
  for (let i = 0; i < lastDoneIdx; i++) {
    if (st[stages[i].id]?.status !== 'done') missedSet.add(stages[i].id);
  }
  let activeIdx = stages.findIndex(s => st[s.id]?.status !== 'done');
  if (activeIdx === -1) activeIdx = stages.length;
  const dates = stages.map(s => st[s.id]?.date).filter(isValidISO);
  const lastDate = dates.length ? dates.slice().sort().pop() : null;
  const idleDays = lastDate ? daysSince(lastDate) : null;
  const completedCount = stages.filter(s => st[s.id]?.status === 'done').length;
  const progressPct = Math.round((completedCount / stages.length) * 100);
  return {
    lastDoneIdx, activeIdx, missedSet,
    isComplete: activeIdx === stages.length,
    idleDays,
    isStale: idleDays !== null && idleDays > STALE_DAYS && activeIdx < stages.length,
    activeStage: stages[activeIdx] || null,
    progressPct,
  };
}

/* ── derived helpers ── */
export const personByName = (people, name) => {
  const k = String(name || '').trim().toLowerCase();
  return people.find(p => p.name.toLowerCase() === k) || null;
};
// Everyone a project/task is assigned to → assignee autocomplete.
export function allPeople(doc) {
  const set = new Set(doc.people.map(p => p.name));
  doc.projects.forEach(p => p.assignee && set.add(p.assignee));
  doc.tasks.forEach(t => (t.assignees || []).forEach(a => a && set.add(a)));
  doc.meetings.forEach(m => (m.attendees || []).forEach(a => a && set.add(a)));
  (doc.approvals || []).forEach(a => { if (a.owner) set.add(a.owner); (a.helpers || []).forEach(h => h && set.add(h)); (a.followups || []).forEach(f => followupOwners(f).forEach(o => set.add(o))); });
  return [...set];
}
// Best open task for a loosely worded title: exact, then contains, then the one sharing the most words. null if nothing is close.
export function nearestTask(tasks, wanted) {
  const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1);
  const n = String(wanted || '').toLowerCase().trim();
  if (!n) return null;
  const list = tasks.filter(t => t.status !== 'done');
  const direct = list.find(t => t.title.toLowerCase() === n) || list.find(t => t.title.toLowerCase().includes(n) || n.includes(t.title.toLowerCase()));
  if (direct) return direct;
  const want = new Set(norm(n));
  let best = null, bestScore = 0;
  for (const t of list) {
    const words = norm(t.title);
    const hit = words.filter(w => want.has(w)).length;
    const score = hit / Math.max(want.size, 1);
    if (hit > 0 && score > bestScore) { best = t; bestScore = score; }
  }
  return bestScore >= 0.34 ? best : null;
}
// Closest approval to a loosely worded name ("STQC", "gem verification"); null if nothing is close. Finished ones only match when nothing open does.
export function nearestApproval(list, wanted) {
  const n = String(wanted || '').toLowerCase().trim();
  if (!n) return null;
  const norm = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1);
  const want = new Set(norm(n));
  const score = a => {
    const t = a.title.toLowerCase();
    if (t === n) return 3;
    if (t.includes(n) || n.includes(t)) return 2;
    const hit = norm(a.title + ' ' + (a.kindLabel || a.kind)).filter(w => want.has(w)).length;
    return hit ? hit / Math.max(want.size, 1) : 0;
  };
  let best = null, bs = 0;
  for (const a of list || []) { const s = score(a) + (approvalOpen(a) ? 0.01 : -0.5); if (s > bs) { best = a; bs = s; } }
  return bs >= 0.34 ? best : null;
}
// Someone given work who isn't on the team and isn't in People yet is added to People (the server does the same, so it holds for everybody).
export function addMissingPeople(d, names, teamNames = []) {
  const known = new Set([...teamNames, ...d.people.map(p => p.name)].map(n => String(n || '').trim().toLowerCase()));
  for (const n of names || []) {
    const name = String(n || '').trim();
    if (!name || known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    d.people.push(normalizePerson({ id: newId(), name, note: 'Added when a task was assigned' }));
  }
}
export const nextTaskOrder = tasks => tasks.reduce((m, t) => Math.max(m, Number(t.order) || 0), 0) + 1;

export { slugify };
