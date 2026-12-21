// Pure helpers behind the dashboard's second row (no React, so they're easy to test).
import { isValidISO } from './format.js';

const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

// Open work with a due date, per person: project steps + open tasks.
export function workloadByOwner(doc, todayISO) {
  const weekEnd = addDays(todayISO, 7);
  const by = new Map();
  const bump = (name, due) => {
    const k = (name || '').trim() || 'Unassigned';
    const r = by.get(k) || { name: k, overdue: 0, week: 0, open: 0 };
    r.open++;
    if (isValidISO(due)) { if (due < todayISO) r.overdue++; else if (due <= weekEnd) r.week++; }
    by.set(k, r);
  };
  for (const p of doc.projects) {
    if (p.status === 'completed') continue;
    for (const s of p.steps || []) if (!s.done) bump(s.assignee || p.assignee, s.due);
  }
  for (const t of doc.tasks) {
    if (t.status === 'done') continue;
    const who = t.assignees && t.assignees.length ? t.assignees : [''];
    who.forEach(w => bump(w, t.due));
  }
  return [...by.values()].sort((a, b) => b.overdue - a.overdue || b.week - a.week || b.open - a.open);
}

// Next meetings that haven't happened yet (today counts), soonest first.
export function upcomingMeetings(doc, todayISO, n = 3) {
  return doc.meetings
    .filter(m => !m.done && m.datetime && m.datetime.slice(0, 10) >= todayISO)
    .sort((a, b) => a.datetime.localeCompare(b.datetime))
    .slice(0, n);
}

// What's on your plate right now: your tasks and project steps that are due today or late.
export function myDueItems(doc, name, todayISO) {
  const me = (name || '').trim().toLowerCase();
  if (!me) return [];
  const out = [];
  for (const t of doc.tasks) {
    if (t.status === 'done' || !isValidISO(t.due) || t.due > todayISO) continue;
    if ((t.assignees || []).some(a => a.toLowerCase() === me)) out.push({ kind: 'task', text: t.title, due: t.due });
  }
  for (const p of doc.projects) {
    if (p.status === 'completed') continue;
    for (const s of p.steps || []) {
      if (s.done || !isValidISO(s.due) || s.due > todayISO) continue;
      if ((s.assignee || p.assignee || '').toLowerCase() === me) out.push({ kind: 'step', text: s.text, project: p.name, due: s.due });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Full oversight (managers, admins) vs a person who only sees their own work.
export const seesEverything = me => !me || (me.perms.projects.view === 'all' && me.perms.tasks.view === 'all');
export const canSeeMoney = me => !me || me.perms.financials === true;
