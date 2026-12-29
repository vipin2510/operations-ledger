// What the signed-in user's role lets them do. Mirrors the server's rules (server/access.js) so the UI can
// hide what would be refused anyway — the server is still the one that enforces them.
// `me` is null before the server answers, and when the app runs without sign-in: treated as full access.
const lc = s => String(s || '').trim().toLowerCase();

const mineProject = (p, me) => (!!lc(me.name) && (lc(p.assignee) === lc(me.name) || (p.members || []).some(m => lc(m) === lc(me.name)) || (p.steps || []).some(s => !s.done && lc(s.assignee) === lc(me.name)))) || p.createdBy === me.email;
const mineTask = (t, me) => (!!lc(me.name) && (t.assignees || []).some(a => lc(a) === lc(me.name))) || t.createdBy === me.email;
// Approvals & certificates: managers and above run all of them; anyone else only sees (and updates) the ones they are responsible for.
const mineApproval = (a, me) => (!!lc(me.name) && (lc(a.owner) === lc(me.name) || (a.helpers || []).some(h => lc(h) === lc(me.name)) || (a.followups || []).some(f => (f.owners && f.owners.length ? f.owners : [f.owner]).some(o => lc(o) === lc(me.name))))) || a.createdBy === me.email;
const scoped = (scope, item, mine, me) => scope === 'all' || (scope === 'own' && mine(item, me));

// Pipelines a person gets to see: everyone with "all projects" sees every pipeline; someone who only sees their own
// projects gets just the pipelines those projects live in.
export function visiblePipelineKeys(doc, me) {
  const keys = Object.keys(doc.pipelines || {});
  if (!me || (me.perms && me.perms.projects && me.perms.projects.view === 'all')) return keys;
  const used = new Set((doc.projects || []).map(p => p.pipeline));
  return keys.filter(k => used.has(k));
}

// Mirrors the server's hard rule: anyone ranked below a developer can never create a project.
export const RANK = { intern: 1, developer: 2, manager: 3, ceo: 5, admin: 5 };   // same as the server: Admin & CEO on top, Manager right below
export const rankOf = (role, rank) => (role in RANK ? RANK[role] : (Number.isInteger(rank) ? rank : 2));       // a role created in the panel brings its own level (me.rank)

export function can(me) {
  if (!me) {
    const yes = () => true;
    return { money: true, createProject: true, editProject: yes, deleteProject: yes, createTask: true, editTask: yes, deleteTask: yes,
      targets: 'edit', meetings: 'edit', people: 'edit', pipelines: true, users: true, comment: true, logTime: true,
      manageApprovals: true, editApproval: yes };
  }
  const p = me.perms;
  return {
    money: p.financials === true,
    createProject: !!p.projects.create && rankOf(me.role, me.rank) >= RANK.developer,
    editProject: x => scoped(p.projects.edit, x, mineProject, me),
    deleteProject: x => !!p.projects.delete && rankOf(me.role, me.rank) >= RANK.ceo && scoped(p.projects.edit, x, mineProject, me),   // only Admin and CEO
    createTask: p.tasks.create,
    editTask: x => scoped(p.tasks.edit, x, mineTask, me),
    deleteTask: x => p.tasks.delete && scoped(p.tasks.edit, x, mineTask, me),
    targets: p.financials ? p.targets : 'none',
    meetings: p.meetings, people: p.people,
    pipelines: p.pipelines, users: p.users, comment: p.comment, logTime: p.logTime,
    manageApprovals: p.people === 'edit',
    editApproval: a => p.people === 'edit' || mineApproval(a, me),
  };
}

// Screens a role may open; anything else falls back to the dashboard.
export function viewAllowed(view, me) {
  const c = can(me);
  if (view === 'meetings') return c.meetings !== 'none';
  if (view === 'people') return c.people !== 'none' || !!c.users;      // People & Team: contacts, and (Admin / CEO) the team tabs
  if (view === 'team' || view === 'ai') return !!c.users;
  return true;
}
