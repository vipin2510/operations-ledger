import { Icon } from './Icon.jsx';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';

// One task → Google Calendar, two buttons: "mine" (only your calendar) and "all" (everyone on the task + the shared team calendar).
// Each turns into a green tick and stops working once it's done (until the due date changes).
export function CalendarButton({ task, className = 'chev', label = false, stop = false }) {
  const cal = useTaskCalendar();
  const one = (scope, text, long) => {
    const added = cal.isAdded(task, scope);
    return (
      <button type="button" key={scope} className={className + ' cal-' + scope + (added ? ' cal-done' : '')} aria-disabled={added}
        aria-label={(added ? 'Already added — ' : '') + long + ': ' + task.title}
        title={added ? 'Already added — ' + long : long}
        onClick={e => { if (stop) e.stopPropagation(); if (!added) cal.add(task, scope); }}>
        <Icon name={added ? 'check' : 'calendar'} />{scope === 'all' && <span className="cal-all-tag">All</span>}{label && <> {added ? 'Added' : text}</>}
      </button>
    );
  };
  return <>{one('me', 'Add to my calendar', 'Add to my Google Calendar')}{one('all', 'Add to whole calendar', 'Add to the whole calendar — everyone on this task and the team calendar')}</>;
}
