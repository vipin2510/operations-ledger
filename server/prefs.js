// Per-person preferences kept on the server, so they follow the person to any browser or device:
// keyboard shortcuts, the dashboard layout (grid | list) and the task view (board | list).
// One row per person ('prefs_<email>'). Everything is validated and size-capped.
import { readRow, writeRow, withLock } from './store.js';

// The sidebar entries a person can put in their own order or hide (the same ids the browser uses).
export const NAV_IDS = ['dashboard', 'pipelines', 'board', 'meetings', 'people', 'followups', 'report', 'connectors', 'shortcuts', 'team', 'settings'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
export const rowId = email => 'prefs_' + String(email || 'local').trim().toLowerCase().replace(/[^a-z0-9@._+-]/g, '_').slice(0, 120);

export function cleanPrefs(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if ('dashView' in o) out.dashView = o.dashView === 'list' ? 'list' : 'grid';
  if ('taskView' in o) out.taskView = o.taskView === 'list' ? 'list' : 'board';
  if ('shortcuts' in o) {
    const seen = new Set();
    out.shortcuts = (Array.isArray(o.shortcuts) ? o.shortcuts : []).slice(0, 60).map(s => ({ id: str(s && s.id, 40), combo: str(s && s.combo, 40), action: str(s && s.action, 80) }))
      .filter(s => s.id && s.action && /^[A-Za-z0-9+]*$/.test(s.combo) && (!s.combo || !seen.has(s.combo)) && (seen.add(s.combo), true));
  }
  if ('nav' in o) {                 // { order:[ids], hidden:[ids] } — the dashboard can't be hidden
    const n = o.nav && typeof o.nav === 'object' ? o.nav : {};
    const ids = v => [...new Set((Array.isArray(v) ? v : []).filter(x => NAV_IDS.includes(x)))];
    out.nav = { order: ids(n.order), hidden: ids(n.hidden).filter(x => x !== 'dashboard') };
  }
  for (const key of ['calendarTasks', 'calendarAll']) {       // tasks this person already put on their own calendar / on everyone's: { taskId: due date at the time }
    if (!(key in o)) continue;
    const src = o[key] && typeof o[key] === 'object' && !Array.isArray(o[key]) ? Object.entries(o[key]) : [];
    out[key] = Object.fromEntries(src.filter(([k, v]) => k && k.length <= 40 && /^\d{4}-\d{2}-\d{2}$/.test(String(v))).slice(-600).map(([k, v]) => [k, String(v)]));
  }
  return out;
}

export async function loadPrefs(email) {
  try { return cleanPrefs(await readRow(rowId(email), {})); } catch { return {}; }
}

export function savePrefs(email, patch) {
  return withLock(rowId(email), async () => {
    const cur = cleanPrefs(await readRow(rowId(email), {}));
    const next = { ...cur, ...cleanPrefs(patch) };
    await writeRow(rowId(email), next);
    return next;
  });
}
