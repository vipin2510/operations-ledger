// The sidebar entries, in the order a new person sees them. Everybody can reorder or hide their own (Settings → Sidebar).
// "People & Team" holds contacts, the team structure, roles and chains as tabs; "Settings" holds Connectors, shortcuts, AI settings and the sidebar itself.
export const NAV_DEFAULT = ['dashboard', 'pipelines', 'board', 'meetings', 'people', 'followups', 'report', 'settings'];
export const NAV_LABELS = {
  dashboard: 'Dashboard', pipelines: 'Pipelines', board: 'Todo', meetings: 'Meetings & Visits', people: 'People & Team', followups: 'Follow-ups',
  report: 'Daily Report', settings: 'Settings',
};
// Which screens belong to which sidebar entry (so the right one lights up on every tab).
export const PEOPLE_VIEWS = ['people', 'team'];
export const SETTINGS_VIEWS = ['settings', 'connectors', 'shortcuts', 'sidebar', 'ai'];

// The entries this person may see at all. `c` = can(me).
export function availableNav(c, doc) {
  const ids = ['dashboard', 'pipelines', 'board'];
  if (c.meetings !== 'none') ids.push('meetings');
  if (c.people !== 'none' || c.users) ids.push('people');
  if (c.manageApprovals || ((doc && doc.approvals) || []).length > 0) ids.push('followups');
  ids.push('report', 'settings');
  return ids;
}
// `available`: the ids this person may see at all. → { order: [ids to show, in order], all: [every available id in their order], hidden: Set }
export function arrangeNav(available, nav) {
  const have = NAV_DEFAULT.filter(id => available.includes(id));
  const want = nav && Array.isArray(nav.order) ? nav.order.filter(id => have.includes(id)) : [];
  const all = [...want, ...have.filter(id => !want.includes(id))];
  const hidden = new Set((nav && Array.isArray(nav.hidden) ? nav.hidden : []).filter(id => id !== 'dashboard' && id !== 'settings' && have.includes(id)));
  return { order: all.filter(id => !hidden.has(id)), all, hidden };
}
