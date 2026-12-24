import { Icon } from './Icon.jsx';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';

// One task → your own Google Calendar. Turns green and stops working once it's there (until the due date changes).
export function CalendarButton({ task, className = 'chev', label = '', stop = false }) {
  const cal = useTaskCalendar();
  const added = cal.isAdded(task);
  return (
    <button type="button" className={className + (added ? ' cal-done' : '')} aria-disabled={added} aria-label={(added ? 'Already on your calendar: ' : 'Add to calendar: ') + task.title}
      title={added ? 'Already on your Google Calendar' : 'Add this task to your Google Calendar'}
      onClick={e => { if (stop) e.stopPropagation(); if (!added) cal.add(task); }}>
      <Icon name={added ? 'check' : 'calendar'} />{label && <> {added ? 'On calendar' : label}</>}
    </button>
  );
}
