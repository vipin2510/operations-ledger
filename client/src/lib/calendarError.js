// Google's calendar errors are long and technical. Say what is wrong and what to do, in one or two short sentences.
export function calendarError(msg) {
  const m = String(msg || '');
  if (/has not been used in project|SERVICE_DISABLED|API has not been|is disabled/i.test(m)) return 'Google Calendar API is switched off for this app’s Google Cloud project. An admin must enable “Google Calendar API” (Google Cloud → APIs & Services → Library), wait a minute, then try again.';
  if (/insufficient|scope|PERMISSION_DENIED|forbidden|403/i.test(m)) return 'Google didn’t allow access to that calendar. Reconnect Google Calendar under Connectors, or share the calendar with the service account.';
  if (/not found|404/i.test(m)) return 'That Google Calendar wasn’t found. Check the calendar ID under Team & Roles.';
  return m.length > 160 ? m.slice(0, 157) + '…' : m;
}
