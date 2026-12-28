// The sidebar entries, in the order a new person sees them. Everybody can reorder or hide their own.
export const NAV_DEFAULT = ['dashboard', 'pipelines', 'board', 'meetings', 'people', 'followups', 'report', 'connectors', 'shortcuts', 'team', 'settings'];
export const NAV_LABELS = {
  dashboard: 'Dashboard', pipelines: 'Pipelines', board: 'Todo', meetings: 'Meetings', people: 'People', followups: 'Follow-ups',
  report: 'Daily Report', connectors: 'Connectors', shortcuts: 'My shortcuts', team: 'Team & Roles', settings: 'AI settings',
};
// `available`: the ids this person may see at all. → { order: [ids to show, in order], all: [every available id in their order], hidden: Set }
export function arrangeNav(available, nav) {
  const have = NAV_DEFAULT.filter(id => available.includes(id));
  const want = nav && Array.isArray(nav.order) ? nav.order.filter(id => have.includes(id)) : [];
  const all = [...want, ...have.filter(id => !want.includes(id))];
  const hidden = new Set((nav && Array.isArray(nav.hidden) ? nav.hidden : []).filter(id => id !== 'dashboard' && have.includes(id)));
  return { order: all.filter(id => !hidden.has(id)), all, hidden };
}
