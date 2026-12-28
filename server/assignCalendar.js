// When work is allotted to someone (a task, a project, or a step with a due date), put it on THEIR Google calendar —
// automatically, right after the save. Only people newly added by someone else get an event, so edits don't repeat it.
import { addEvents, readServiceAccount } from './routes/calendar.js';
import { loadAccess } from './gate.js';
import { followupsOf } from './access.js';

const lc = s => String(s || '').trim().toLowerCase();
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const todayIST = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const list = v => (Array.isArray(v) ? v : []).map(x => String(x || '').trim()).filter(Boolean);

const projectPeople = p => [p.assignee, ...list(p.members)].map(x => String(x || '').trim()).filter(Boolean);

// Pure: compare the ledger before and after a save → one calendar event per (person, allotment).
export function newAssignments(before, after, byName, now = new Date()) {
  const out = [];
  const me = lc(byName);
  const by = byName ? 'Assigned by ' + byName : 'Assigned';
  const day = d => (ISO.test(d || '') ? d : todayIST(now));
  const push = (name, ev) => { if (name && lc(name) !== me) out.push({ ...ev, people: [name] }); };

  const oldTasks = new Map((before.tasks || []).map(t => [t.id, t]));
  for (const t of after.tasks || []) {
    if (t.status === 'done') continue;
    const had = new Set(list((oldTasks.get(t.id) || {}).assignees).map(lc));
    for (const n of list(t.assignees)) if (!had.has(lc(n))) {
      push(n, { summary: 'Task: ' + t.title, description: [by, t.priority && t.priority !== 'normal' ? 'Priority: ' + t.priority : '', 'Open ledgeop to update it.'].filter(Boolean).join('\n'), allDay: true, date: day(t.due) });
    }
  }

  const oldProj = new Map((before.projects || []).map(p => [p.id, p]));
  for (const p of after.projects || []) {
    const o = oldProj.get(p.id) || {};
    const had = new Set(projectPeople(o).map(lc));
    for (const n of projectPeople(p)) if (!had.has(lc(n))) {
      push(n, { summary: 'Project: ' + p.name, description: [by, p.client ? 'Client: ' + p.client : '', p.nextStep ? 'Next step: ' + p.nextStep : ''].filter(Boolean).join('\n'), allDay: true, date: day(p.nextDue) });
    }
    const oldSteps = new Map((o.steps || []).map(s => [s.id, s]));
    for (const s of p.steps || []) {
      if (s.done || !s.assignee || !ISO.test(s.due || '')) continue;
      const os = oldSteps.get(s.id);
      if (os && lc(os.assignee) === lc(s.assignee) && os.due === s.due) continue;
      push(s.assignee, { summary: 'Step: ' + s.text, description: [by, 'Project: ' + p.name].join('\n'), allDay: true, date: s.due });
    }
  }

  // Follow-up chains: every follow-up that has a date puts a reminder on its person's calendar (its own person, else the chain's owner) —
  // when it is added, or its date or person changes. A date that has already gone lands on today.
  const oldAp = new Map((before.approvals || []).map(a => [a.id, a]));
  const t0 = todayIST(now);
  for (const a of after.approvals || []) {
    if (a.stage === 'done' || a.stage === 'dropped') continue;
    const o = oldAp.get(a.id) || {};
    const was = new Map(followupsOf(o).map(f => [f.id, f]));
    for (const f of followupsOf(a)) {
      if (f.done || !ISO.test(f.date || '')) continue;
      const whoAll = f.owners && f.owners.length ? f.owners : (a.owner ? [a.owner] : []);
      if (!whoAll.length) continue;
      const w = was.get(f.id);
      const hadWho = new Set(w && !w.done && w.date === f.date ? (w.owners && w.owners.length ? w.owners : (o.owner ? [o.owner] : [])).map(lc) : []);
      for (const who of whoAll) {
      if (hadWho.has(lc(who))) continue;
      push(who, { summary: 'Follow-up: ' + f.text + ' — ' + a.title, description: [by, 'For: ' + a.title, a.authority ? 'Office: ' + a.authority : '', 'Open ledgeop → Follow-ups to update it.'].filter(Boolean).join('\n'), allDay: true, date: f.date >= t0 ? f.date : t0 });
      }
    }
  }
  return out;
}

// Creates the events; never throws (a calendar problem must not break saving). → { added:[names], unreached:[names], failed:[{people,error}] } or null
export async function addAssignmentsToCalendars(before, after, byName) {
  try {
    const events = newAssignments(before, after, byName).slice(0, 30);
    if (!events.length) return null;
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT || '';
    const access = await loadAccess();
    const { results, failed, unreached } = await addEvents(events, access.users, { defaultId: '', sa: raw ? readServiceAccount() : null, raw });
    const added = [...new Set(results.flatMap(r => String(r.people).split(', ').filter(Boolean)))];
    return { added, unreached: unreached.filter(n => !added.includes(n)), failed: failed.map(f => ({ people: f.people, error: f.error })) };
  } catch (e) {
    console.error('assignment calendar:', e.message);
    return null;
  }
}
