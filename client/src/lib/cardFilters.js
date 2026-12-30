// How each dashboard card narrows its list. `d` is a due date (YYYY-MM-DD) or '', `t` today. Pure, so it can be tested.
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export const DUE_FILTERS = [['all', 'All'], ['overdue', 'Overdue'], ['today', 'Due today'], ['week', 'This week']];

export function dueMatches(filter, d, t) {
  if (!filter || filter === 'all') return true;
  if (!d) return false;
  if (filter === 'overdue') return d < t;
  if (filter === 'today') return d === t;
  if (filter === 'week') return d >= t && d <= addDays(t, 7);
  return true;
}

// Tasks: "latest" = newest added first; the rest keep the soonest-due order.
export function filterTasks(rows, filter, t) {
  if (filter === 'latest') return rows.slice().sort((a, b) => String(b.t.createdAt || '').localeCompare(String(a.t.createdAt || '')) || (b.t.order || 0) - (a.t.order || 0));
  return rows.filter(r => dueMatches(filter, r.t.due, t));
}
