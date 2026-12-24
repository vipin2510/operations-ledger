// "Add to calendar" for tasks. It goes on the signed-in person's own Google Calendar only. Which tasks they already put there is
// remembered per person (prefs.calendarTasks = { taskId: dueDateAtTheTime }), so the same task can't be added twice —
// unless its due date has changed since, in which case adding it again makes sense.
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';

export function useTaskCalendar() {
  const { doc, calendarAdd, me } = useLedger();
  const toast = useToast();
  const { prefs, setPref } = usePrefs();
  const done = prefs.calendarTasks && typeof prefs.calendarTasks === 'object' ? prefs.calendarTasks : {};

  const isAdded = t => !!t && !!t.id && !!t.due && done[t.id] === t.due;
  const event = t => {
    const proj = t.projectId ? doc.projects.find(p => p.id === t.projectId) : null;
    const description = [(t.assignees || []).length ? 'Assigned: ' + t.assignees.join(', ') : '', proj ? 'Project: ' + proj.name : ''].filter(Boolean).join('\n');
    return { summary: 'Task: ' + t.title, description, allDay: true, date: t.due, people: me && me.name ? [me.name] : [] };
  };
  const remember = list => setPref({ calendarTasks: Object.fromEntries(Object.entries({ ...done, ...Object.fromEntries(list.map(t => [t.id, t.due])) }).slice(-600)) });

  const add = async t => {
    if (!t.due) { toast('Give this task a due date first — then it can go on the calendar.', null, 5000); return false; }
    if (isAdded(t)) { toast('Already on your Google Calendar.', null, 3000); return false; }
    const ok = await calendarAdd([event(t)]);
    if (ok) remember([t]);
    return ok;
  };
  const addMany = async tasks => {
    const fresh = tasks.filter(t => t.due && !isAdded(t));
    if (!fresh.length) { toast(tasks.some(isAdded) ? 'All of these are already on your Google Calendar.' : 'No open tasks with a due date to add.'); return false; }
    const ok = await calendarAdd(fresh.map(event));
    if (ok) remember(fresh);
    return ok;
  };
  return { add, addMany, isAdded };
}
