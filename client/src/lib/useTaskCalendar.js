// "Add to calendar" for tasks, two ways:
//   scope 'me'  — only your own Google Calendar.
//   scope 'all' — the calendars of the people on the task (at your level or below) and the shared team calendar, plus yours.
// What you already added is remembered per person and per scope (prefs.calendarTasks / prefs.calendarAll = { taskId: dueDateAtTheTime }),
// so the same task can't be added twice the same way — unless its due date has changed since.
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';

const KEY = { me: 'calendarTasks', all: 'calendarAll' };

export function useTaskCalendar() {
  const { doc, calendarAdd, me } = useLedger();
  const toast = useToast();
  const { prefs, setPref } = usePrefs();
  const doneMap = scope => (prefs[KEY[scope]] && typeof prefs[KEY[scope]] === 'object' ? prefs[KEY[scope]] : {});

  const isAdded = (t, scope = 'me') => !!t && !!t.id && !!t.due && doneMap(scope)[t.id] === t.due;
  const event = t => {
    const proj = t.projectId ? doc.projects.find(p => p.id === t.projectId) : null;
    const description = [t.createdByName ? 'Owner: ' + t.createdByName : '', (t.assignees || []).length ? 'Assigned: ' + t.assignees.join(', ') : '', proj ? 'Project: ' + proj.name : ''].filter(Boolean).join('\n');
    return { summary: 'Task: ' + t.title, description, allDay: true, date: t.due, people: [...new Set([...(t.assignees || []), ...(me && me.name ? [me.name] : [])])] };
  };
  const remember = (list, scope) => setPref({ [KEY[scope]]: Object.fromEntries(Object.entries({ ...doneMap(scope), ...Object.fromEntries(list.map(t => [t.id, t.due])) }).slice(-600)) });

  const add = async (t, scope = 'me') => {
    if (!t.due) { toast('Give this task a due date first — then it can go on the calendar.', null, 5000); return false; }
    if (isAdded(t, scope)) { toast('Already added.', null, 3000); return false; }
    const ok = await calendarAdd([event(t)], scope);
    if (ok) remember([t], scope);
    return ok;
  };
  const addMany = async (tasks, scope = 'me') => {
    const fresh = tasks.filter(t => t.due && !isAdded(t, scope));
    if (!fresh.length) { toast(tasks.some(t => isAdded(t, scope)) ? 'All of these are already added.' : 'No open tasks with a due date to add.'); return false; }
    const ok = await calendarAdd(fresh.map(event), scope);
    if (ok) remember(fresh, scope);
    return ok;
  };
  return { add, addMany, isAdded };
}
