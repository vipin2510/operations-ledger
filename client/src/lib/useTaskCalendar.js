// "Add to calendar" for one task. Goes on the assignees' Google Calendars (or yours, if nobody is assigned).
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function useTaskCalendar() {
  const { doc, calendarAdd, me } = useLedger();
  const toast = useToast();
  return t => {
    if (!t.due) { toast('Give this task a due date first — then it can go on the calendar.', null, 5000); return; }
    const proj = t.projectId ? doc.projects.find(p => p.id === t.projectId) : null;
    const people = (t.assignees || []).length ? t.assignees : (me && me.name ? [me.name] : []);
    const description = [(t.assignees || []).length ? 'Assigned: ' + t.assignees.join(', ') : '', proj ? 'Project: ' + proj.name : ''].filter(Boolean).join('\n');
    calendarAdd([{ summary: 'Task: ' + t.title, description, allDay: true, date: t.due, people }]);
  };
}
