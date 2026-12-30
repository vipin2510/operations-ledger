// Roles, permissions and the rules that apply a client's change-patch to the ledger.
// Everything here is pure (no I/O) so it can be unit-tested.
import { LISTS } from '../shared/patch.js';
import { cleanTender } from '../shared/tender.js';
import { cleanOems } from '../shared/oem.js';

const FULL = { view: 'all', edit: 'all', create: true, delete: true };
export const DEFAULT_ROLES = {
  admin: {
    label: 'Admin', system: true,
    perms: { projects: { ...FULL }, tasks: { ...FULL }, financials: true, targets: 'edit', meetings: 'edit', people: 'edit', pipelines: true, users: true, comment: true, logTime: true },
  },
  // CEO: sees and edits everything, including money, and can manage the team; admin stays the only "system" role.
  ceo: {
    label: 'CEO',
    perms: { projects: { ...FULL }, tasks: { ...FULL }, financials: true, targets: 'edit', meetings: 'edit', people: 'edit', pipelines: true, users: true, comment: true, logTime: true },
  },
  manager: {
    label: 'Manager',
    perms: { projects: { ...FULL, delete: false }, tasks: { ...FULL }, financials: true, targets: 'edit', meetings: 'edit', people: 'edit', pipelines: false, users: false, comment: true, logTime: true },
  },
  developer: {
    label: 'Developer',
    perms: { projects: { view: 'own', edit: 'own', create: false, delete: false }, tasks: { view: 'own', edit: 'own', create: true, delete: false }, financials: false, targets: 'none', meetings: 'view', people: 'view', pipelines: false, users: false, comment: true, logTime: true },
  },
  intern: {
    label: 'Intern',
    perms: { projects: { view: 'own', edit: 'none', create: false, delete: false }, tasks: { view: 'own', edit: 'own', create: true, delete: false }, financials: false, targets: 'none', meetings: 'none', people: 'none', pipelines: false, users: false, comment: true, logTime: true },
  },
};

const SCOPES = ['all', 'own', 'none'];
const LEVELS = ['edit', 'view', 'none'];
const lc = s => String(s || '').trim().toLowerCase();
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

// Coerce arbitrary input into a well-formed permission set (anything missing becomes the safest value).
export function cleanPerms(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const coll = c => {
    const x = c && typeof c === 'object' ? c : {};
    return { view: SCOPES.includes(x.view) ? x.view : 'none', edit: SCOPES.includes(x.edit) ? x.edit : 'none', create: x.create === true, delete: x.delete === true };
  };
  const lvl = v => (LEVELS.includes(v) ? v : 'none');
  return {
    projects: coll(r.projects), tasks: { ...coll(r.tasks), create: true },   // everybody — interns too — can create tasks (and put them on themselves); the scope settings still limit what else they can touch
    financials: r.financials === true,
    targets: lvl(r.targets), meetings: lvl(r.meetings), people: lvl(r.people),
    pipelines: r.pipelines === true, users: r.users === true, comment: r.comment === true, logTime: r.logTime === true,
  };
}

// A phone number as WhatsApp wants it: "+" and the digits. Ten digits are taken as Indian (+91…); anything else must be 8-15 digits with its country code.
// → '' when there is none, or null when it is not a usable number.
export function cleanPhone(raw) {
  let d = String(raw == null ? '' : raw).replace(/[^\d]/g, '');
  if (!d) return '';
  if (d.length === 11 && d[0] === '0') d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 8 && d.length <= 15 ? '+' + d : null;
}

const KEY = /^[a-z][a-z0-9_-]{0,23}$/;
export const MAIN_CHAIN = 'main';        // the default chain (users whose `chain` is empty)
// Parallel chains of people ("CA office", "Tender office" …). Stored next to the users: { key: { label } }.
export function cleanChains(raw) {
  const out = {};
  for (const [key, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!KEY.test(key) || key === MAIN_CHAIN || !v || typeof v !== 'object') continue;
    out[key] = { label: str(v.label, 40).trim() || key };
  }
  return out;
}

export function cleanRoles(raw) {
  const out = {};
  for (const [key, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!KEY.test(key) || !v || typeof v !== 'object') continue;
    const r = { label: str(v.label, 40).trim() || key, perms: cleanPerms(v.perms) };
    if (v.system) r.system = true;
    if (!(key in ROLE_RANK)) { const n = Math.round(Number(v.rank)); r.rank = n >= 1 && n <= 4 ? n : 2; }       // a role you create sits between Intern (1) and Manager (3)… up to just under the CEO (4)
    r.chain = typeof v.chain === 'string' && KEY.test(v.chain) && v.chain !== MAIN_CHAIN ? v.chain : '';              // the chain this role sits in on the org chart (and the chain people get when given the role)
    r.seeBelow = v.seeBelow !== false;                                                                      // may see the people at their own level and below (in their chain)
    r.seeChains = [...new Set((Array.isArray(v.seeChains) ? v.seeChains : []).map(c => String(c)).filter(c => c === MAIN_CHAIN || KEY.test(c)))].slice(0, 30);   // other chains they are allowed to see
    if (!(key in ROLE_RANK) || ROLE_RANK[key] < 5) r.perms.users = false;                                   // only Admin and CEO ever manage the team
    out[key] = r;
  }
  // The admin role is built in: always present, always full rights. So is the CEO — with the right to manage the team.
  out.admin = { ...DEFAULT_ROLES.admin, seeBelow: true, seeChains: [], chain: '' };
  out.ceo = { ...(out.ceo || DEFAULT_ROLES.ceo), seeBelow: true, seeChains: [], chain: '' };
  out.ceo.perms = { ...out.ceo.perms, users: true };
  return out;
}

/* ── role ranks: nobody can put someone ABOVE their own role on their work — they can only raise a request ── */
export const ROLE_RANK = { intern: 1, developer: 2, manager: 3, ceo: 5, admin: 5 };   // Admin & CEO at the top, Manager right below them
let CUSTOM_RANK = {};     // ranks of the roles created in the panel (kept in step with the stored roles)
export const setRoleRanks = roles => { CUSTOM_RANK = {}; for (const [k, r] of Object.entries(roles || {})) if (!(k in ROLE_RANK) && r && Number.isInteger(r.rank)) CUSTOM_RANK[k] = r.rank; };
export const roleRank = role => (role in ROLE_RANK ? ROLE_RANK[role] : (role in CUSTOM_RANK ? CUSTOM_RANK[role] : 2));   // a custom role ranks as set in the panel (default: like a developer)

// Which people may `viewer` see? Admin and CEO see everybody. Everyone else: themselves; their own chain (the people at their level
// and below — only if their role allows "see people below"); and the other chains their role has been allowed to see.
// withAbove: also the people ranked above them in their own chain and the top level (Admin/CEO) — needed to raise a request to them.
export const chainKey = u => (u && u.chain) || MAIN_CHAIN;
export function visiblePeople(viewer, users, roles, { withAbove = false } = {}) {
  const myRank = roleRank(viewer.role);
  const list = users || [];
  if (myRank >= ROLE_RANK.ceo) return list;
  const role = (roles && roles[viewer.role]) || {};
  const below = role.seeBelow !== false;
  const extra = new Set(Array.isArray(role.seeChains) ? role.seeChains : []);
  const mine = chainKey(viewer);
  return list.filter(u => {
    if (u.email && u.email === viewer.email) return true;
    const r = roleRank(u.role);
    if (r >= ROLE_RANK.ceo) return withAbove;
    if (chainKey(u) === mine) return r > myRank ? withAbove : below;
    return extra.has(chainKey(u));
  });
}
// Hard rule, whatever a role's settings say: anyone ranked below a developer can never create a project themselves.
// Hard rule too: only the top level (Admin, CEO) can delete a project — Manager and below never can, whatever a role's settings say.
export const canDeleteProjects = user => !!user.perms.projects.delete && roleRank(user.role) >= ROLE_RANK.ceo;
export const canCreateProjects = user => !!user.perms.projects.create && roleRank(user.role) >= ROLE_RANK.developer;

/* ── who owns what ── */
const hasName = (list, user) => (list || []).some(n => lc(n) === lc(user.name) && lc(user.name));
export const isMyProject = (p, u) => lc(p.assignee) === lc(u.name) && !!lc(u.name) || hasName(p.members, u) || (p.steps || []).some(s => !s.done && lc(s.assignee) === lc(u.name) && !!lc(u.name)) || p.createdBy === u.email;
export const isMyTask = (t, u) => hasName(t.assignees, u) || t.createdBy === u.email;
// A meeting is private to the people in it (its attendees) and whoever set it up. Admin-like users (who manage the team) see them all.
export const isMyMeeting = (m, u) => hasName(m.attendees, u) || m.createdBy === u.email;
const meetingSees = (m, u) => !!u.perms.users || isMyMeeting(m, u);
const inScope = (scope, item, mine, u) => scope === 'all' || (scope === 'own' && mine(item, u));

/* ── what a user may read ── */
export function filterDoc(doc, user) {
  const p = user.perms;
  const out = { ...doc };
  out.projects = (doc.projects || []).filter(x => inScope(p.projects.view, x, isMyProject, user)).map(x => (p.financials ? x : hideMoney(x)));
  out.tasks = (doc.tasks || []).filter(x => inScope(p.tasks.view, x, isMyTask, user));
  if (p.projects.view !== 'all' && doc.pipelines) {        // someone who only sees their own projects only gets the pipelines those live in
    const used = new Set(out.projects.map(x => x.pipeline));
    out.pipelines = Object.fromEntries(Object.entries(doc.pipelines).filter(([k]) => used.has(k)));
  }
  out.meetings = p.meetings === 'none' ? [] : (doc.meetings || []).filter(m => meetingSees(m, user));
  out.people = p.people === 'none' ? [] : (doc.people || []);
  out.approvals = (doc.approvals || []).filter(a => canManageApprovals(user) || isMyApproval(a, user));
  if (p.targets === 'none' || !p.financials) out.targets = {};
  const visible = new Set([...out.projects.map(x => x.id), ...out.tasks.map(x => x.id), ...out.approvals.map(x => x.id)]);
  out.activity = (doc.activity || []).filter(e => p.projects.view === 'all' && p.tasks.view === 'all' ? true : ((e.by === user.email && !user.viewAs) || visible.has(e.entityId))).slice(-300);
  return out;
}
function hideMoney(project) {
  const c = { ...project, value: 0 };
  if (Array.isArray(project.firms)) c.firms = project.firms.map(f => ({ ...f, value: 0 }));
  return c;
}
function restoreMoney(old, next) {
  const c = { ...next, value: old.value };
  if (Array.isArray(old.firms)) c.firms = old.firms; else delete c.firms;
  return c;
}

/* ── comments & time logs: append-only, stamped by the server ── */
function mergeEntries(oldArr, incArr, canAdd, stamp, canRemove) {
  const old = Array.isArray(oldArr) ? oldArr : [];
  const inc = Array.isArray(incArr) ? incArr : [];
  const incIds = new Set(inc.map(x => x && x.id));
  const kept = canRemove ? old.filter(x => incIds.has(x.id)) : old;
  if (!canAdd) return kept;
  const have = new Set(old.map(x => x.id));
  const added = inc.filter(x => x && typeof x === 'object' && x.id && !have.has(x.id)).map(stamp).filter(Boolean).slice(0, 20);
  return [...kept, ...added];
}
const stampComment = (u, now) => c => {
  const text = str(c.text, 2000).trim();
  return text ? { id: str(c.id, 40), text, by: u.email, byName: u.name || u.email, at: now } : null;
};
const stampLog = (u, now) => l => {
  const hours = Number(l.hours);
  if (!(hours > 0 && hours <= 24)) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(l.date || '') ? l.date : now.slice(0, 10);
  return { id: str(l.id, 40), hours: Math.round(hours * 100) / 100, date, note: str(l.note, 200), by: u.email, byName: u.name || u.email };
};

/* ── task "seen" and "done" trail: always stamped here (real person, real time), never trusted from the browser ── */
// Only a person who is on the task (by name) can mark it seen, and only for themselves; "view as" never counts.
function stampSeen(n, old, user, now) {
  let seen = (Array.isArray(old && old.seen) ? old.seen : []).filter(s => s && s.email && s.at).slice(0, 50);
  const claims = Array.isArray(n.seen) && n.seen.some(s => s && lc(s.email) === lc(user.email));
  const onIt = !user.viewAs && lc(user.name) && names(n.assignees).some(a => lc(a) === lc(user.name));
  if (claims && onIt && !seen.some(s => lc(s.email) === lc(user.email))) seen = [...seen, { email: user.email, name: user.name || user.email, at: now }];
  n.seen = seen;
  return n;
}
function stampDone(n, old, user, now) {
  const o = old || {};
  const history = (Array.isArray(o.history) ? o.history : []).slice(-29);
  const wasDone = o.status === 'done', isDone = n.status === 'done';
  const who = { by: user.email, byName: user.name || user.email };
  if (isDone && !wasDone) { n.doneAt = now; n.doneBy = who.byName; n.doneByEmail = who.by; history.push({ at: now, ...who, action: 'done' }); }
  else if (!isDone && wasDone) { n.doneAt = null; n.doneBy = null; n.doneByEmail = null; history.push({ at: now, ...who, action: 'reopened' }); }
  else { n.doneAt = o.doneAt || null; n.doneBy = o.doneBy || null; n.doneByEmail = o.doneByEmail || null; }
  n.history = history;
  return n;
}

/* ── approvals & certificates (GeM verification, STQC, copyright…): a separate follow-up tracker ── */
export const APPROVAL_STAGES = ['prep', 'submitted', 'review', 'query', 'done', 'dropped'];
const APPROVAL_KINDS = ['gem', 'stqc', 'copyright', 'company', 'other'];
// Managers (and above — whoever may edit People) see and run every approval; everyone else only the ones they are responsible for.
export const canManageApprovals = user => user.perms.people === 'edit';
export const isMyApproval = (a, u) => (!!lc(u.name) && (lc(a.owner) === lc(u.name) || followupsOf(a).some(f => f.owners.some(o => lc(o) === lc(u.name))))) || hasName(a.helpers, u) || a.createdBy === u.email;
const isoDay = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
const rows = (v, n) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object').slice(0, n) : []);
const rid = (v, pre) => str(v, 40).trim() || pre + Math.random().toString(36).slice(2, 9);
// The follow-ups of one chain: each has its own date and (optionally) its own person. Older items carried a single "next follow-up"
// (nextDate / nextAction) plus impediments — those read as follow-ups, with stable ids so saving them again is not mistaken for new work.
function followupsRaw(a) {
  if (!a || typeof a !== 'object') return [];
  // The old "documents needed" rows are follow-ups too: "Get <document>", due date and person kept, done once the paper was in hand.
  const fromPapers = have => rows(a.papers, 80).map((p, i) => ({ id: 'fu_' + (str(p.id, 40).trim() || 'p' + i), text: ('Get ' + str(p.name, 160).trim()).slice(0, 300), name: str(p.name, 160).trim(), date: isoDay(p.due), owner: str(p.who, 120).trim(), done: p.state === 'have' || p.state === 'submitted', doneAt: '', doneBy: '' }))
    .filter(f => f.name && !have.has(f.id)).map(({ name, ...f }) => f);
  if (Array.isArray(a.followups)) {
    const base = rows(a.followups, 60).map(f => {
      const date = isoDay(f.date);
      return { id: rid(f.id, 'fu'), text: str(f.text, 300).trim() || (date ? 'Follow up' : ''), date, owners: f.owners, owner: str(f.owner, 120).trim(), done: !!f.done, doneAt: str(f.doneAt, 40), doneBy: str(f.doneBy, 120) };
    }).filter(f => f.text);
    return [...base, ...fromPapers(new Set(base.map(f => f.id)))].slice(0, 100);
  }
  const out = [];
  if (isoDay(a.nextDate) || str(a.nextAction, 300).trim()) out.push({ id: 'fu_' + str(a.id, 60) + '_n', text: str(a.nextAction, 300).trim() || 'Follow up', date: isoDay(a.nextDate), owner: '', done: false, doneAt: '', doneBy: '' });
  for (const b of rows(a.blockers, 40)) {
    const text = str(b.text, 400).trim();
    if (text) out.push({ id: 'fu_' + str(b.id, 40), text: text + (str(b.with, 160).trim() ? ' — with ' + str(b.with, 160).trim() : ''), date: '', owner: str(b.owner, 120).trim(), done: !!b.resolvedAt, doneAt: isoDay(b.resolvedAt), doneBy: '' });
  }
  return [...out, ...fromPapers(new Set(out.map(f => f.id)))].slice(0, 100);
}
// A follow-up can be with several people: "owners" is the list; "owner" stays as the first of them (older code and saved data read that).
const ownersFin = f => {
  const raw = Array.isArray(f.owners) ? f.owners : (f.owner ? [f.owner] : []);
  const seen = new Set();
  const o = raw.map(x => str(x, 120).trim()).filter(x => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 8);
  return { ...f, owners: o, owner: o[0] || '' };
};
export const followupsOf = a => followupsRaw(a).map(ownersFin);
// Coerce whatever the browser sent into a well-formed approval (caps every text and list; drops empty rows).
export function cleanApproval(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    id: str(r.id, 60), title: str(r.title, 200).trim(),
    kind: APPROVAL_KINDS.includes(r.kind) ? r.kind : 'other', kindLabel: str(r.kindLabel, 60).trim(),
    authority: str(r.authority, 120).trim(), refNo: str(r.refNo, 80).trim(), projectId: str(r.projectId, 60),
    owner: str(r.owner, 120).trim(), helpers: names(r.helpers).slice(0, 10).map(x => str(x, 120)),
    stage: APPROVAL_STAGES.includes(r.stage) ? r.stage : 'prep',
    lastFollowUp: isoDay(r.lastFollowUp), followups: followupsOf(r),
    createdAt: isoDay(r.createdAt),
  };
}
// When the stage changed, who moved it and the trail — stamped here so "how long has it been stuck" can be trusted.
function stampStage(n, old, user, now) {
  const o = old || {};
  const history = (Array.isArray(o.history) ? o.history : []).slice(-29);
  if (!old) { n.stageAt = now; n.stageBy = user.name || user.email; }
  else if (o.stage !== n.stage) { n.stageAt = now; n.stageBy = user.name || user.email; history.push({ at: now, by: user.email, byName: user.name || user.email, from: o.stage, to: n.stage }); }
  else { n.stageAt = o.stageAt || now; n.stageBy = o.stageBy || ''; }
  n.history = history;
  n.doneAt = n.stage === 'done' ? ((old && o.stage === 'done' && o.doneAt) || now) : null;
  return n;
}
// Who ticked a follow-up done, and when — stamped here, not trusted from the browser.
function stampFollowups(n, old, user, now) {
  const was = new Map(followupsOf(old).map(f => [f.id, f]));
  n.followups = (n.followups || []).map(f => {
    if (!f.done) return { ...f, doneAt: '', doneBy: '' };
    const o = was.get(f.id);
    return o && o.done ? { ...f, doneAt: o.doneAt || now, doneBy: o.doneBy || '' } : { ...f, doneAt: now, doneBy: user.name || user.email };
  });
  return n;
}
function describeApproval(old, n, ev) {
  if (old.stage !== n.stage) ev('status', 'approval', n, 'moved to ' + n.stage);
  const had = new Map(followupsOf(old).map(f => [f.id, f]));
  for (const f of n.followups || []) {
    const was = had.get(f.id);
    if (!was) { if (!f.done) ev('next', 'approval', n, 'new follow-up: ' + str(f.text, 100) + (f.date ? ' (' + f.date + ')' : '') + (f.owners && f.owners.length ? ' → ' + f.owners.join(', ') : '')); }
    else if (!was.done && f.done) ev('next', 'approval', n, 'follow-up done: ' + str(f.text, 100));
  }
  (n.comments || []).filter(c => !(old.comments || []).some(o => o.id === c.id)).forEach(c => ev('comment', 'approval', n, 'follow-up: ' + str(c.text, 120)));
}

/* ── apply a patch ── */
const names = list => (Array.isArray(list) ? list : []).map(x => String(x || '').trim()).filter(Boolean);

// People an item mentions as its owners: project owner + members + step owners, or a task's assignees.
function ownersOf(it, noun) {
  return noun === 'project' ? [it.assignee, ...names(it.members), ...(Array.isArray(it.steps) ? it.steps : []).map(s => s && s.assignee)] : names(it.assignees);
}

// Strip anyone ranked above the sender from an item's owners (only those newly added) and turn them into pending requests.
function guardAssign(n, old, noun, user, ctx, now, ev, requested) {
  const users = (ctx && ctx.users) || [];
  const myRank = roleRank(user.role);
  const rankOf = name => { const u = users.find(x => x.active !== false && lc(x.name) === lc(name) && lc(name)); return u ? roleRank(u.role) : 0; };
  const had = new Set(ownersOf(old || {}, noun).map(lc));
  const tooHigh = new Set();
  for (const nm of ownersOf(n, noun)) if (nm && !had.has(lc(nm)) && rankOf(nm) > myRank) tooHigh.add(lc(nm));
  // People you cannot see (another chain you are not allowed into, or below you when your role does not see below) cannot be given work either.
  if (ctx && ctx.roles) {
    const seen = new Set(visiblePeople({ ...user, chain: ctx.chain }, users, ctx.roles, { withAbove: true }).map(u => lc(u.name)));
    const hide = new Set();
    for (const nm of ownersOf(n, noun)) if (nm && !had.has(lc(nm)) && !tooHigh.has(lc(nm)) && users.some(x => lc(x.name) === lc(nm)) && !seen.has(lc(nm))) hide.add(lc(nm));
    if (hide.size) {
      if (noun === 'project') {
        if (hide.has(lc(n.assignee))) n.assignee = '';
        n.members = names(n.members).filter(x => !hide.has(lc(x)));
        if (Array.isArray(n.steps)) n.steps = n.steps.map(s => (s && hide.has(lc(s.assignee)) ? { ...s, assignee: '' } : s));
      } else n.assignees = names(n.assignees).filter(x => !hide.has(lc(x)));
    }
  }
  // requests: the client may only dismiss existing ones; new ones come from here
  const incoming = new Set((Array.isArray(n.requests) ? n.requests : []).map(r => r && r.id));
  let reqs = (old && Array.isArray(old.requests) ? old.requests : []).filter(r => incoming.has(r.id));
  if (tooHigh.size) {
    const strip = v => (tooHigh.has(lc(v)) ? '' : v);
    if (noun === 'project') {
      n.assignee = strip(n.assignee);
      n.members = names(n.members).filter(x => !tooHigh.has(lc(x)));
      if (Array.isArray(n.steps)) n.steps = n.steps.map(s => (s && tooHigh.has(lc(s.assignee)) ? { ...s, assignee: '' } : s));
    } else n.assignees = names(n.assignees).filter(x => !tooHigh.has(lc(x)));
    for (const key of tooHigh) {
      const display = ownersOf(old || {}, noun).concat(ownersOf(n, noun)).find(x => lc(x) === key) || key;
      const real = users.find(x => lc(x.name) === key);
      const label = real ? real.name : key;
      if (!reqs.some(r => lc(r.name) === key)) reqs.push({ id: 'rq' + now + Math.random().toString(36).slice(2, 6), name: label, by: user.email, byName: user.name || user.email, at: now });
      requested.push({ name: label, item: str(n.name || n.title, 80) });
      ev('request', noun, n, 'asked for ' + label + ' to be added (they rank above ' + (user.name || user.email) + ')');
      void display;
    }
  }
  // whoever is now actually on the item no longer needs a pending request
  const on = new Set(ownersOf(n, noun).map(lc));
  n.requests = reqs.filter(r => !on.has(lc(r.name))).slice(0, 20);
  return n;
}

export function applyPatch(doc, patch, user, now = new Date().toISOString(), ctx = {}) {
  const requested = [];
  const p = user.perms;
  const out = structuredClone(doc || {});
  for (const k of LISTS) if (!Array.isArray(out[k])) out[k] = [];
  if (!Array.isArray(out.activity)) out.activity = [];
  const events = [];
  const denied = [];
  const assigned = new Set();     // names put on tasks or follow-ups by this patch
  const ev = (kind, entity, item, text) => events.push({ id: 'ev' + now + Math.random().toString(36).slice(2, 7), at: now, by: user.email, byName: user.name || user.email, kind, entity, entityId: item.id, entityName: str(item.name || item.title, 120), text });

  const rep = (patch && patch.replace) || {};
  if (rep.pipelines !== undefined) { if (p.pipelines) out.pipelines = rep.pipelines; else denied.push('pipelines'); }
  if (rep.targets !== undefined) { if (p.targets === 'edit' && p.financials) out.targets = rep.targets; else denied.push('targets'); }

  for (const k of LISTS) {
    const ups = (patch && patch.upsert && patch.upsert[k]) || [];
    const rms = (patch && patch.remove && patch.remove[k]) || [];
    const byId = new Map(out[k].map(x => [x.id, x]));

    if (k === 'approvals') {
      const manage = canManageApprovals(user);
      for (const it of ups) if (it && typeof it === 'object' && it.id) {
        const old = byId.get(it.id);
        let n = cleanApproval(it);
        if (!n.title) { denied.push('approval:' + it.id); continue; }
        if (!old) {
          if (!manage) { denied.push('approval:' + it.id); continue; }
          n = { ...n, createdBy: user.email, createdByName: user.name || user.email, createdAt: n.createdAt || now.slice(0, 10) };
          n.comments = mergeEntries([], it.comments, p.comment, stampComment(user, now));
          n = stampFollowups(stampStage(n, null, user, now), null, user, now);
          out[k].push(n); byId.set(n.id, n);
          for (const a of [n.owner, ...n.followups.flatMap(f => f.owners)]) if (a) assigned.add(a);
          ev('created', 'approval', n, 'started tracking “' + str(n.title, 80) + '”');
        } else if (manage || isMyApproval(old, user)) {
          n = { ...n, createdBy: old.createdBy, createdByName: old.createdByName, createdAt: old.createdAt || n.createdAt };
          if (!manage) n = { ...n, title: old.title, kind: old.kind, kindLabel: old.kindLabel, projectId: old.projectId, owner: old.owner, helpers: old.helpers || [] };   // the person chasing it can't hand it to someone else
          n.comments = mergeEntries(old.comments, it.comments, p.comment, stampComment(user, now), p.users);
          n = stampFollowups(stampStage(n, old, user, now), old, user, now);
          out[k][out[k].findIndex(x => x.id === old.id)] = n; byId.set(n.id, n);
          for (const a of [n.owner, ...n.followups.flatMap(f => f.owners)]) if (a) assigned.add(a);
          describeApproval(old, n, ev);
        } else denied.push('approval:' + it.id);
      }
      for (const id of rms) {
        const old = byId.get(id);
        if (!old) continue;
        if (manage) { out[k] = out[k].filter(x => x.id !== id); ev('deleted', 'approval', old, 'stopped tracking “' + str(old.title, 80) + '”'); }
        else denied.push('approval:' + id);
      }
      continue;
    }

    if (k === 'meetings' || k === 'people') {                  // simple lists: all-or-nothing by level
      if (!ups.length && !rms.length) continue;
      if (p[k] !== 'edit') { denied.push(k); continue; }
      const mt = k === 'meetings';
      for (const it of ups) if (it && it.id) {
        const i = out[k].findIndex(x => x.id === it.id);
        if (i >= 0) { if (mt && !meetingSees(out[k][i], user)) { denied.push('meeting:' + it.id); continue; } out[k][i] = mt ? { ...it, createdBy: out[k][i].createdBy, createdByName: out[k][i].createdByName } : it; }
        else out[k].push(mt ? { ...it, createdBy: user.email, createdByName: user.name || user.email } : it);
      }
      if (rms.length) out[k] = out[k].filter(x => !rms.includes(x.id) || (mt && !meetingSees(x, user)));      // you can't remove a meeting you can't see
      continue;
    }

    const R = p[k];
    const mine = k === 'projects' ? isMyProject : isMyTask;
    const noun = k === 'projects' ? 'project' : 'task';
    for (const it of ups) {
      if (!it || typeof it !== 'object' || !it.id) continue;
      const old = byId.get(it.id);
      if (!old) {
        if (!R.create || (k === 'projects' && !canCreateProjects(user))) { denied.push(noun + ':' + it.id); continue; }
        let n = { ...it, createdBy: user.email, createdByName: user.name || user.email, comments: [], timeLogs: [] };
        if (k === 'projects' && !p.financials) n = { ...n, value: 0, firms: [] };
        if (k === 'projects') { delete n.docs; delete n.docsAt; delete n.docsBy; n.oems = cleanOems(n.oems); { const tn = cleanTender(n.tender); if (tn) n.tender = tn; else delete n.tender; } }
        n.comments = mergeEntries([], it.comments, p.comment, stampComment(user, now));
        n.timeLogs = mergeEntries([], it.timeLogs, p.logTime, stampLog(user, now));
        if (k === 'tasks' && !names(n.assignees).length) n.assignees = [user.name || user.email];   // a new task with nobody on it lands on whoever created it
        n = guardAssign(n, null, noun, user, ctx, now, ev, requested);
        if (k === 'tasks') n = stampDone(stampSeen(n, null, user, now), null, user, now);
        out[k].push(n); byId.set(n.id, n);
        if (k === 'tasks') for (const a of names(n.assignees)) assigned.add(a);
        ev('created', noun, n, 'created ' + noun + ' “' + str(n.name || n.title, 80) + '”');
      } else if (inScope(R.edit, old, mine, user)) {
        let n = { ...it, createdBy: old.createdBy, createdByName: old.createdByName };
        if (k === 'projects' && !p.financials) n = restoreMoney(old, n);
        n.comments = mergeEntries(old.comments, it.comments, p.comment, stampComment(user, now), p.users);
        n.timeLogs = mergeEntries(old.timeLogs, it.timeLogs, p.logTime, stampLog(user, now), p.users);
        if (k === 'projects') {
          n.docs = old.docs; n.docsAt = old.docsAt; n.docsBy = old.docsBy; n.oems = cleanOems(n.oems);
          { const tn = cleanTender(n.tender); if (tn) n.tender = tn; else delete n.tender; }      // the old project documentation feature is gone; what was saved stays as it was
        }
        n = guardAssign(n, old, noun, user, ctx, now, ev, requested);
        if (k === 'tasks') n = stampDone(stampSeen(n, old, user, now), old, user, now);
        out[k][out[k].findIndex(x => x.id === old.id)] = n; byId.set(n.id, n);
        if (k === 'tasks') for (const a of names(n.assignees)) assigned.add(a);
        describeChange(old, n, noun, ev);
      } else if (inScope(R.view, old, mine, user) && (p.comment || p.logTime)) {   // read-only item: may still comment / log time
        const n = { ...old };
        n.comments = mergeEntries(old.comments, it.comments, p.comment, stampComment(user, now), false);
        n.timeLogs = mergeEntries(old.timeLogs, it.timeLogs, p.logTime, stampLog(user, now), false);
        if (k === 'tasks') n.seen = stampSeen({ assignees: old.assignees, seen: it.seen }, old, user, now).seen;      // a task you can only read still records that you opened it
        const grew = (n.comments || []).length > (old.comments || []).length || (n.timeLogs || []).length > (old.timeLogs || []).length || (n.seen || []).length > (old.seen || []).length;
        if (!grew) { denied.push(noun + ':' + it.id); continue; }
        out[k][out[k].findIndex(x => x.id === old.id)] = n; byId.set(n.id, n);
        describeChange(old, n, noun, ev);
      } else denied.push(noun + ':' + it.id);
    }
    for (const id of rms) {
      const old = byId.get(id);
      if (!old) continue;
      if (R.delete && (k !== 'projects' || canDeleteProjects(user)) && inScope(R.edit, old, mine, user)) { out[k] = out[k].filter(x => x.id !== id); ev('deleted', noun, old, 'deleted ' + noun + ' “' + str(old.name || old.title, 80) + '”'); }
      else denied.push(noun + ':' + id);
    }
  }
  // Work can be given to anyone, not only the team. Someone new (not on the team, not in People yet) is added to People automatically —
  // whatever the sender's own rights over the People list.
  if (assigned.size) {
    const known = new Set([...((ctx && ctx.users) || []).map(u => lc(u.name)), ...(out.people || []).map(x => lc(x && x.name))]);
    if (!Array.isArray(out.people)) out.people = [];
    for (const a of assigned) if (!known.has(lc(a))) { known.add(lc(a)); out.people.push({ id: 'p' + now.replace(/\D/g, '').slice(-9) + Math.random().toString(36).slice(2, 6), name: str(a, 120), phone: '', email: '', role: '', note: 'Added when work was assigned' }); }
  }
  out.activity = [...out.activity, ...events].slice(-500);
  return { doc: out, events, denied, requested };
}

function describeChange(old, n, noun, ev) {
  if (noun === 'project') {
    if (old.status !== n.status) ev('status', noun, n, 'set status to ' + n.status);
    if ((old.assignee || '') !== (n.assignee || '')) ev('assign', noun, n, 'assigned to ' + (n.assignee || 'nobody'));
    if ((old.nextStep || '') !== (n.nextStep || '') && n.nextStep) ev('next', noun, n, 'next step: ' + str(n.nextStep, 100));
    for (const [sid, st] of Object.entries(n.stages || {})) {
      if ((old.stages && old.stages[sid] && old.stages[sid].status) !== st.status) ev('stage', noun, n, 'moved stage ' + sid + ' → ' + str(st.status, 20).replace('_', ' '));
    }
  } else {
    if ((old.column || old.status) !== (n.column || n.status)) ev('moved', noun, n, 'moved to ' + (n.column || n.status));
    if (old.status !== 'done' && n.status === 'done') ev('done', noun, n, 'completed');
  }
  const newC = (n.comments || []).filter(c => !(old.comments || []).some(o => o.id === c.id));
  newC.forEach(c => ev('comment', noun, n, 'commented: ' + str(c.text, 120)));
  const newL = (n.timeLogs || []).filter(c => !(old.timeLogs || []).some(o => o.id === c.id));
  newL.forEach(l => ev('time', noun, n, 'logged ' + l.hours + 'h'));
}
