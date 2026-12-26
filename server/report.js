// Daily report: who did what on a given day, shown up the reporting chain.
// Pure functions (no I/O) so the hierarchy rules can be unit-tested.

const lc = s => String(s || '').trim().toLowerCase();

// Everyone who reports to `email`, directly or through others.
export function subordinatesOf(users, email) {
  const kids = new Map();
  for (const u of users) if (u.active !== false && u.reportsTo) (kids.get(lc(u.reportsTo)) || kids.set(lc(u.reportsTo), []).get(lc(u.reportsTo))).push(u.email);
  const out = new Set(); const stack = [...(kids.get(lc(email)) || [])];
  while (stack.length) { const e = stack.pop(); if (out.has(e) || e === lc(email)) continue; out.add(e); stack.push(...(kids.get(e) || [])); }
  return out;
}

// Setting `email` to report to `reportsTo` would create a loop (A→B→A).
export const wouldCycle = (users, email, reportsTo) => !!reportsTo && (lc(reportsTo) === lc(email) || subordinatesOf(users, email).has(lc(reportsTo)));

// The date (YYYY-MM-DD) of an ISO timestamp in the viewer's timezone (tz = Date.getTimezoneOffset(), e.g. -330 for IST).
export const localDate = (iso, tz = 0) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t - tz * 60000).toISOString().slice(0, 10) : ''; };

// Rows to show, in tree order with a depth: the viewer first, then their reports. `seeAll` → the whole organisation.
export function scopeTree(users, me, seeAll) {
  const active = users.filter(u => u.active !== false);
  const byEmail = new Map(active.map(u => [lc(u.email), u]));
  const kids = new Map();
  for (const u of active) { const k = u.reportsTo && byEmail.has(lc(u.reportsTo)) ? lc(u.reportsTo) : ''; (kids.get(k) || kids.set(k, []).get(k)).push(u); }
  const sort = a => a.sort((x, y) => (x.name || x.email).localeCompare(y.name || y.email));
  const rows = []; const seen = new Set();
  const walk = (u, depth) => { if (seen.has(lc(u.email))) return; seen.add(lc(u.email)); rows.push({ user: u, depth }); sort(kids.get(lc(u.email)) || []).forEach(c => walk(c, depth + 1)); };
  const self = byEmail.get(lc(me.email)) || { email: me.email, name: me.name, role: me.role };
  if (seeAll) {
    sort(kids.get('') || []).forEach(u => walk(u, 0));
    active.forEach(u => walk(u, 0));                       // anything left over (cycles) still appears
    if (!seen.has(lc(self.email))) rows.unshift({ user: self, depth: 0 });
  } else walk(self, 0);
  return rows;
}

export function buildReport({ users, doc, notes }, me, date, tz, seeAll) {
  const rows = scopeTree(users, me, seeAll);
  const day = e => localDate(e.at, tz) === date;
  const events = (doc.activity || []).filter(day);
  const logs = [];
  for (const [kind, list] of [['project', doc.projects || []], ['task', doc.tasks || []]]) {
    for (const item of list) for (const l of item.timeLogs || []) if (l.date === date) logs.push({ ...l, entity: kind, entityName: item.name || item.title || '' });
  }
  // Tasks finished on this day, from the tasks themselves (so it is right for any past day, not only the last few hundred log lines).
  // Older tasks with no "finished by" fall back to whoever they were assigned to, by their finish date.
  const doneOn = t => (t.doneAt ? localDate(t.doneAt, tz) : t.completedAt || '') === date;
  const finished = (doc.tasks || []).filter(t => t.status === 'done' && doneOn(t));
  const people = rows.map(({ user, depth }) => {
    const email = lc(user.email);
    const doneTasks = finished.filter(t => (t.doneByEmail ? lc(t.doneByEmail) === email : t.doneBy ? lc(t.doneBy) === lc(user.name) : (t.assignees || []).some(a => lc(a) === lc(user.name))))
      .map(t => ({ id: t.id, title: t.title, at: t.doneAt || '', delayReason: t.delayReason || '' }))
      .sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const mine = events.filter(e => lc(e.by) === email && !(e.kind === 'done' && doneTasks.length)).map(e => ({ at: e.at, kind: e.kind, entity: e.entity, entityName: e.entityName, text: e.text }));
    const myLogs = logs.filter(l => lc(l.by) === email).map(l => ({ hours: l.hours, note: l.note || '', entityName: l.entityName, entity: l.entity }));
    const entries = (notes || []).filter(n => lc(n.email) === email && n.date === date).sort((a, b) => String(a.at).localeCompare(String(b.at)))
      .map(n => ({ id: n.id || n.at, at: n.at, text: n.text }));
    return {
      email: user.email, name: user.name || user.email, role: user.role || '', reportsTo: user.reportsTo || '', depth,
      events: mine, timeLogs: myLogs, hours: Math.round(myLogs.reduce((s, l) => s + l.hours, 0) * 100) / 100,
      doneTasks, done: doneTasks.length || mine.filter(e => e.kind === 'done').length, entries,
    };
  });
  // Roll each person's totals up to everyone above them (a manager's line includes their team).
  const byEmail = new Map(people.map(p => [lc(p.email), p]));
  for (const p of people) {
    const team = subordinatesOf(users, p.email);
    const own = [p, ...[...team].map(e => byEmail.get(e)).filter(Boolean)];
    p.teamSize = own.length - 1;
    p.rollup = { actions: own.reduce((s, x) => s + x.events.length, 0), hours: Math.round(own.reduce((s, x) => s + x.hours, 0) * 100) / 100, done: own.reduce((s, x) => s + x.done, 0), reported: own.filter(x => x.events.length || x.hours || x.entries.length).length };
  }
  return { date, people };
}
