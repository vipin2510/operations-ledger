// Personal keyboard shortcuts. Each shortcut is { id, combo: 'Alt+T', action: 'new_task' | 'go:board' | … }.
// Stored in this browser, separately for each signed-in person.
import { visiblePipelineKeys, can } from './perms.js';

const MODS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const PLAIN_MODS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph']);

// 'Alt+T' from a keydown event (null while only a modifier is held). Letters/digits use the physical key so Alt/Option combos stay stable.
export function eventToCombo(e) {
  if (PLAIN_MODS.has(e.key)) return null;
  let key = e.key;
  if (/^Key[A-Z]$/.test(e.code || '')) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code || '')) key = e.code.slice(5);
  else if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean);
  return [...MODS.filter(m => mods.includes(m)), key].join('+');
}

// Keys that browsers keep for themselves — they can't be overridden by a web page.
const RESERVED = new Set(['Ctrl+T', 'Ctrl+W', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+R', 'Ctrl+L', 'Ctrl+Q', 'Alt+F4', 'Ctrl+F4', 'Ctrl+Shift+Q', 'F5', 'F11', 'F12', 'Meta+T', 'Meta+W', 'Meta+N', 'Meta+Q']);
export function comboProblem(combo) {
  if (!combo) return 'Press the keys you want.';
  const parts = combo.split('+');
  const hasMod = parts.some(p => p === 'Ctrl' || p === 'Alt' || p === 'Meta');
  if (!hasMod && !/^F\d{1,2}$/.test(combo)) return 'Include Ctrl, Alt or ⌘ (so normal typing is never hijacked) — or use an F-key.';
  if (RESERVED.has(combo)) return combo + ' is reserved by the browser. Try an Alt combination.';
  return '';
}

const keyFor = me => 'ops_shortcuts:' + ((me && me.email) || 'local').toLowerCase();
export function loadShortcuts(me) {
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(me)) || '[]');
    return Array.isArray(raw) ? raw.filter(s => s && typeof s.combo === 'string' && typeof s.action === 'string').map(s => ({ id: String(s.id || s.combo), combo: s.combo, action: s.action })) : [];
  } catch { return []; }
}
export function saveShortcuts(me, list) { try { localStorage.setItem(keyFor(me), JSON.stringify(list)); } catch { /* private mode */ } }

const PAGES = [['dashboard', 'Dashboard'], ['board', 'Board'], ['meetings', 'Meetings'], ['people', 'People'], ['docs', 'Docs'], ['report', 'Daily Report'], ['connectors', 'Connectors'], ['shortcuts', 'My shortcuts']];

// Everything a shortcut can do, for the picker. Only what this person is allowed to do is offered.
export function shortcutActions(doc, me) {
  const c = can(me);
  const out = [
    { id: 'chatbot', label: 'Open the chatbot', group: 'Do' },
    c.createTask && { id: 'new_task', label: 'New task', group: 'Do' },
    c.createProject && { id: 'new_project', label: 'New project', group: 'Do' },
    c.meetings === 'edit' && { id: 'new_meeting', label: 'New meeting', group: 'Do' },
    c.createProject && { id: 'notes', label: 'Notes → projects', group: 'Do' },
    ...PAGES.filter(([k]) => k !== 'meetings' || c.meetings !== 'none').filter(([k]) => k !== 'people' || c.people !== 'none').map(([k, l]) => ({ id: 'go:' + k, label: 'Open ' + l, group: 'Go to' })),
    c.users && { id: 'go:team', label: 'Open Team & Roles', group: 'Go to' },
    c.users && { id: 'go:settings', label: 'Open AI settings', group: 'Go to' },
    { id: 'go:all', label: 'Open All projects', group: 'Go to' },
    ...visiblePipelineKeys(doc, me).map(k => ({ id: 'go:' + k, label: 'Open pipeline: ' + doc.pipelines[k].label, group: 'Go to' })),
  ];
  return out.filter(Boolean);
}
