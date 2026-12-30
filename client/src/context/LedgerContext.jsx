// The ledger document + persistence. localStorage is the instant offline cache; the server
// (/api/ledger → Supabase) is the shared source of truth. Components change data through
// commit(fn): fn receives a deep copy of the document to mutate; the result is saved.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, viewAs } from '../lib/api.js';
import { today, newId, isValidISO } from '../lib/format.js';
import { calendarError } from '../lib/calendarError.js';
import {
  emptyDoc, normalizeDoc, normalizeProject, isPipeline,
  personByName, nearestTask, nearestApproval, addMissingPeople, normalizeTask, nextTaskOrder, normalizeMeeting, markDone,
} from '../lib/model.js';
import { clampToTender } from '../lib/model.js';
import { visiblePipelineKeys, can, rankOf } from '../lib/perms.js';
import { useToast } from './ToastContext.jsx';
import { useAuth } from './AuthContext.jsx';

export const STORAGE_KEY = 'ops_ledger_v4';
// The local copy is kept per way of viewing: while an admin works "as" another role, that role's (smaller) view has its own copy,
// so switching back and forth never shows the other view's leftovers.
const storageKey = () => STORAGE_KEY + (viewAs.get() ? ':as-' + viewAs.get() : '');
const LedgerCtx = createContext(null);
export const useLedger = () => useContext(LedgerCtx);

const hhmm = () => {
  const t = new Date();
  return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
};

function loadLocal() {
  try {
    const raw = localStorage.getItem(storageKey());
    return { doc: normalizeDoc(raw ? JSON.parse(raw) : {}, { exact: !!raw }), failed: false };
  } catch (e) {
    console.error('Load error:', e);
    return { doc: emptyDoc(), failed: true };
  }
}

const FIXED_VIEWS = ['dashboard', 'board', 'meetings', 'people', 'followups', 'report', 'team', 'connectors', 'settings', 'shortcuts', 'sidebar', 'ai'];
const pathToView = p => {
  const clean = String(p || '/').replace(/\/+$/, '');
  const m = clean.match(/^\/pipelines\/([^/]+)$/);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
  const v = clean.slice(1) || 'dashboard';
  return v === 'approvals' ? 'followups' : v;        // the page used to live at /approvals
};
const viewToPath = v => (FIXED_VIEWS.includes(v) ? '/' + v : '/pipelines/' + encodeURIComponent(v));   // 'all' → /pipelines/all

// One message for a whole save/add: who got it on their calendar, then ONE warning for everyone who is not connected — one person
// being unreachable never stops the rest.
export const calendarReport = ({ added = [], unreached = [], failed = [], created = null }) => {
  const bits = [];
  if (added.length) bits.push('Added to ' + added.join(', ') + (added.length === 1 ? '’s' : '’') + ' Google Calendar.');
  else if (created) bits.push('Added ' + created + ' to Google Calendar.');
  if (unreached.length) bits.push('Not added for ' + unreached.join(', ') + ' — ' + (unreached.length > 1 ? 'they haven’t' : 'they haven’t') + ' connected Google Calendar (Connectors → Connect Google Calendar).');
  if (failed.length) bits.push((added.length || created ? failed.length + ' failed: ' : '') + calendarError(failed[0].error));
  if (!bits.length) return null;
  return { text: bits.join(' '), kind: failed.length ? 'error' : (unreached.length ? null : 'success'), ms: unreached.length || failed.length ? 9000 : 5000 };
};


export function LedgerProvider({ children, initialMe = null }) {   // initialMe: lets tests render as a given user
  const toast = useToast();
  const { phase } = useAuth();
  const initial = useMemo(loadLocal, []);
  const [doc, setDoc] = useState(initial.doc);
  // Each page has its own URL: /dashboard, /board, /meetings, … and /pipelines/<key>.
  const [view, setViewState] = useState(() => pathToView(typeof window === 'undefined' ? '/' : window.location.pathname));
  const setView = useCallback((v, opts) => {
    setViewState(v);
    const path = viewToPath(v);
    if (window.location.pathname !== path) window.history[opts && opts.replace ? 'replaceState' : 'pushState'](null, '', path);
  }, []);
  useEffect(() => {
    if (window.location.pathname.replace(/\/+$/, '') === '/approvals') window.history.replaceState(null, '', '/followups');   // old bookmarks
  }, []);
  useEffect(() => {
    const onPop = () => setViewState(pathToView(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [expandedId, setExpandedId] = useState(null);
  const [pipeFilter, setPipeFilter] = useState('');     // the pipeline list narrowed by a badge on top of it: '' | active | tasks | overdue | value
  useEffect(() => { setPipeFilter(''); }, [view]);
  const [ownerFocus, setOwnerFocus] = useState('');      // a person whose tasks the Todo page should show when it opens (set by clicking them on the Dashboard)
  const [sync, setSync] = useState('');

  const docRef = useRef(doc);
  docRef.current = doc;
  const dirty = useRef(false);        // a local edit not yet persisted
  const [roster, setTeam] = useState([]);   // the people in this organisation (Team & Roles): { name, role }
  const [me, setMe] = useState(initialMe);   // who is signed in + their rights (null until the server answers)
  // The only people work can be assigned to: members of the organisation who don't rank above you (an intern can't put a manager on a task).
  const isAbove = x => !!me && rankOf(x.role, x.rank) > rankOf(me.role, me.rank) && !(me.name && x.name.toLowerCase() === me.name.toLowerCase());
  const team = useMemo(() => roster.filter(x => !isAbove(x)).map(x => x.name), [roster, me]);          // eslint-disable-line react-hooks/exhaustive-deps
  const rosterNames = useMemo(() => roster.map(x => x.name), [roster]);
  const above = useMemo(() => roster.filter(isAbove).map(x => x.name), [roster, me]);                    // eslint-disable-line react-hooks/exhaustive-deps
  const saveTimer = useRef(null);     // debounced cloud save pending
  const blockers = useRef(false);     // set by UI when an editor is open (no background reloads)

  useEffect(() => {
    if (initial.failed) toast('Saved data was unreadable — starting fresh. Your old data is untouched until the next save.', 'error', 6000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── persist after local edits ── */
  useEffect(() => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      localStorage.setItem(storageKey(), JSON.stringify(doc));
      setSync('Saved ' + hhmm());
    } catch (e) {
      console.error('Save error:', e);
      toast('Could not save — storage may be full or blocked (private window?). Export your data as a backup.', 'error', 7000);
    }
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      saveTimer.current = null;
      try {
        const r = await api('/api/ledger', { method: 'POST', body: { data: docRef.current } });
        setSync(r.ok ? 'Synced ' + hhmm() : 'offline (local only)');
        const cal = r.ok ? r.data.calendar : null;
        if (cal) { const m = calendarReport(cal); if (m) toast(m.text, m.kind, m.ms); }
        const asked = r.ok && Array.isArray(r.data.requested) ? r.data.requested : [];
        if (asked.length) {      // someone ranked above you can't be put on your work — the server turned it into a request
          toast('Request raised for ' + [...new Set(asked.map(x => x.name))].join(', ') + ' — they rank above you, so they (or someone senior) must approve.', null, 8000);
          dirty.current = false; if (reloadRef.current) reloadRef.current();
        }
      } catch { setSync('offline (local only)'); }
    }, 600);
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = useCallback(fn => {
    dirty.current = true;
    setDoc(prev => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  }, []);

  /* ── cloud load (on sign-in, and when the tab regains focus) ── */
  const refreshTeam = useCallback(() => api('/api/access?roster=1').then(t => { if (t.ok && Array.isArray(t.data.roster)) setTeam(t.data.roster.filter(x => x && x.name)); }).catch(() => {}), []);
  const cloudLoad = useCallback(async () => {
    if (dirty.current || saveTimer.current) return; // never clobber unsaved edits
    try {
      const r = await api('/api/ledger');
      if (!r.ok) { setSync('offline (local only)'); return; }
      if (r.data.me) setMe(r.data.me);
      refreshTeam();
      const data = r.data.data;
      if (data && typeof data === 'object' && Object.keys(data).length) {
        const next = normalizeDoc(data, { exact: true });
        try { localStorage.setItem(storageKey(), JSON.stringify(next)); } catch { /* ignore */ }
        setDoc(next);
      }
      setSync('Synced ' + hhmm());
    } catch { setSync('offline (local only)'); }
  }, []);

  const reloadRef = useRef(null);
  reloadRef.current = cloudLoad;
  useEffect(() => { if (phase === 'open') cloudLoad(); }, [phase, cloudLoad]);

  useEffect(() => {
    const onFocus = () => { if (phase === 'open' && !blockers.current) cloudLoad(); };
    // Another browser tab saved → reflect it here.
    const onStorage = e => {
      if (e.key === STORAGE_KEY && !dirty.current) {
        try { setDoc(normalizeDoc(JSON.parse(e.newValue || '{}'))); } catch { /* ignore */ }
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('storage', onStorage); };
  }, [phase, cloudLoad]);

  // A view that no longer exists (e.g. a deleted section) falls back to the dashboard.
  useEffect(() => {
    // Wait for the first load so a deep link to a pipeline isn't bounced before the ledger arrives.
    if (!FIXED_VIEWS.includes(view) && view !== 'all' && sync && (!isPipeline(doc.pipelines, view) || !visiblePipelineKeys(doc, me).includes(view))) setView('dashboard', { replace: true });
  }, [view, doc, me, sync, setView]);

  /* ── helpers shared by several screens ── */
  // Someone's WhatsApp number: the one they connected themselves (Connectors), else the one saved for them under People.
  const rosterRef = useRef([]);
  rosterRef.current = roster;
  // Contacts and WhatsApp numbers are one thing: the Contacts entry first, else the number saved on the team member.
  const phoneOf = useCallback(name => {
    const k = String(name || '').trim().toLowerCase();
    const person = personByName(docRef.current.people, name);
    const mine = rosterRef.current.find(x => x.name.toLowerCase() === k && x.phone);
    const raw = (person && person.phone) || (mine && mine.phone) || '';
    const d = String(raw).replace(/\D/g, '');
    return d.length === 10 ? '+91' + d : raw;       // a bare 10-digit Indian mobile number gets its country code
  }, []);
  const whatsappTo = useCallback((name, msg) => {
    const phone = phoneOf(name);
    if (!phone) {
      toast('No phone number for "' + name + '" yet — add it in Contacts.');
      setView('people');
      return;
    }
    const ph = phone.replace(/[^\d]/g, '');
    window.open('https://wa.me/' + ph + (msg ? '?text=' + encodeURIComponent(msg) : ''), '_blank', 'noopener');
  }, [toast]);

  const notifyTask = useCallback(task => {
    api('/api/notify', { method: 'POST', body: { type: 'task_assigned', task } }).catch(() => {});
  }, []);

  const calendarAdd = useCallback(async (events, scope = 'me') => {
    if (!events.length) { toast('Nothing to add.'); return false; }
    toast('Adding to Google Calendar…', null, 2000);
    try {
      const r = await api('/api/calendar', { method: 'POST', body: { events, scope } });
      if (!r.ok) throw new Error(r.data.error || ('Calendar error (' + r.status + ').'));
      const m = calendarReport({ created: r.data.created || 0, unreached: r.data.unreached || [], failed: r.data.failed || [] });
      toast(m ? m.text : 'Added ' + events.length + ' to Google Calendar.', m ? m.kind : 'success', m ? m.ms : 5000);
      return (r.data.created || 0) > 0;
    } catch (e) { toast(e.message, 'error', 7000); return false; }
  }, [toast]);

  // Jump to a project's section with its row expanded.
  const openProject = useCallback(id => {
    const proj = docRef.current.projects.find(p => p.id === id);
    if (!proj) return;
    setView(proj.pipeline);
    setExpandedId(id);
    setTimeout(() => {
      const el = document.querySelector(`[data-row-id="${CSS.escape(id)}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  }, []);

  /* ── apply a structured action coming from the voice assistant ── */
  const applyVoiceAction = useCallback((action, transcript) => {
    if (!action || !action.action || action.action === 'none') {
      toast(action && action.summary ? action.summary : ('Heard: “' + (transcript || '') + '” — no command recognised.'), null, 7000);
      return;
    }
    const d = docRef.current;
    const findProject = guess => {
      if (!guess) return null;
      const n = String(guess).toLowerCase().trim();
      return d.projects.find(p => p.name.toLowerCase() === n)
        || d.projects.find(p => p.name.toLowerCase().includes(n) || n.includes(p.name.toLowerCase()));
    };

    if (action.action === 'add_project') {
      if (!can(me).createProject) { toast('Your role can’t create projects — ask someone senior to add it.', 'error', 6000); return; }
      const pipeline = isPipeline(d.pipelines, action.pipeline) ? action.pipeline : (isPipeline(d.pipelines, view) ? view : 'ai');
      const id = newId();
      const proj = normalizeProject({
        id, pipeline, stages: {}, createdAt: today(), updatedAt: today(),
        name: action.name || transcript || 'Untitled Project',
        client: action.client || '', firm: action.firm || '',
        value: Number(action.value) || 0, contact: action.contact || '',
        assignee: action.assignee || '', nextStep: action.nextStep || '',
        nextDue: action.nextDue || '', notes: action.notes || '',
      }, d.pipelines);
      commit(x => { x.projects.push(proj); });
      setView(pipeline); setExpandedId(id);
      toast('Added: ' + proj.name, 'success', 5000);
      return;
    }

    if (action.action === 'add_report') {
      const text = String(action.text || transcript || '').trim();
      if (!text) return;
      api('/api/report', { method: 'POST', body: { date: today(), text } })
        .then(r => (r.ok ? toast('Added to today’s report.', 'success', 4000) : toast(r.data.error || 'Could not add to the report.', 'error', 6000)))
        .catch(() => toast('Could not reach the server.', 'error', 6000));
      return;
    }

    if (action.action === 'add_meeting') {
      const m = normalizeMeeting({ title: action.title || action.name || transcript, datetime: action.datetime || '', location: action.location || '', attendees: Array.isArray(action.attendees) ? action.attendees : [], agenda: action.notes || '' });
      if (!m) { toast('Couldn’t add that meeting — it needs a title.', 'error', 6000); return; }
      commit(x => { x.meetings.push(m); });
      toast('Meeting added: ' + m.title, 'success', 5000);
      return;
    }

    if (action.action === 'complete_task') {
      const n = String(action.title || action.name || '').toLowerCase().trim();
      const open = d.tasks.filter(t => t.status !== 'done');
      const hit = n && (open.find(t => t.title.toLowerCase() === n) || open.find(t => t.title.toLowerCase().includes(n) || n.includes(t.title.toLowerCase())));
      if (!hit) { toast('Couldn’t find an open task matching “' + (action.title || '?') + '”.', 'error', 7000); return; }
      commit(x => { const t = x.tasks.find(q => q.id === hit.id); if (t) markDone(t, me); });
      toast('Task done: ' + hit.title, 'success', 5000);
      return;
    }

    if (action.action === 'log_followup') {
      // "STQC: test report mil gayi" — ticks the open follow-up that best matches what was said; a due date adds a new follow-up.
      const hit = nearestApproval(d.approvals, action.title || action.name);
      if (!hit) { toast('Couldn’t find a follow-up chain close to “' + (action.title || '?') + '”.', 'error', 7000); return; }
      if (!can(me).editApproval(hit)) { toast('You can’t update “' + hit.title + '”.', 'error', 6000); return; }
      const said = String(action.text || transcript || '').toLowerCase();
      const words = s => new Set(String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && w !== 'get'));
      const sw = words(said);
      let pick = null, best = 0;
      for (const f of hit.followups.filter(q => !q.done)) { const n = [...words(f.text)].filter(w => sw.has(w)).length; if (n > best) { best = n; pick = f; } }
      const due = clampToTender(d.projects.find(p => p.id === hit.projectId), action.due && isValidISO(action.due) ? action.due : '', false).date;
      if (!pick && !due) { toast('Couldn’t tell which follow-up you meant on “' + hit.title + '” — open it and tick it.', 'error', 7000); return; }
      commit(x => {
        const c = x.approvals.find(q => q.id === hit.id); if (!c) return;
        if (pick) { const f = c.followups.find(q => q.id === pick.id); if (f) { f.done = true; c.lastFollowUp = today(); } }
        if (due) c.followups.push({ id: newId(), text: 'Follow up', date: due, owner: '', done: false });
      });
      toast((pick ? 'Done: ' + pick.text : 'Follow-up added') + ' — ' + hit.title, 'success', 5000);
      return;
    }

    if (action.action === 'delete_task') {
      const hit = nearestTask(d.tasks, action.title || action.name);
      if (!hit) { toast('Couldn’t find an open task close to “' + (action.title || '?') + '”.', 'error', 7000); return; }
      if (!can(me).deleteTask(hit)) { toast('Your role can’t delete “' + hit.title + '”.', 'error', 6000); return; }
      commit(x => {
        x.tasks = x.tasks.filter(t => t.id !== hit.id);
        (x.meetings || []).forEach(m => { if (Array.isArray(m.taskIds)) m.taskIds = m.taskIds.filter(id => id !== hit.id); });
      });
      toast('Task deleted: ' + hit.title, 'success', 5000);
      return;
    }

    if (action.action === 'update_task') {
      const hit = nearestTask(d.tasks, action.title || action.name);
      if (!hit) { toast('Couldn’t find an open task close to “' + (action.title || '?') + '”.', 'error', 7000); return; }
      if (!can(me).editTask(hit)) { toast('You can’t edit “' + hit.title + '”.', 'error', 6000); return; }
      const linked = action.targetProject ? findProject(action.targetProject) : null;
      let due = action.due && isValidISO(action.due) ? action.due : '';
      const tp = linked || d.projects.find(p => p.id === hit.projectId);
      let pulled = false;
      if (due || linked) { const cl = clampToTender(tp, due || hit.due); if (cl.date && (cl.moved || due)) { pulled = cl.moved; due = cl.date; } }
      commit(x => {
        const t = x.tasks.find(q => q.id === hit.id); if (!t) return;
        if (action.newTitle && String(action.newTitle).trim()) t.title = String(action.newTitle).trim().slice(0, 200);
        if (action.assignee && String(action.assignee).trim()) { t.assignees = [String(action.assignee).trim()]; addMissingPeople(x, t.assignees, rosterNames); }
        if (due) t.due = due;
        if (['high', 'normal', 'low'].includes(action.priority)) t.priority = action.priority;
        if (linked) { t.projectId = linked.id; t.pipeline = linked.pipeline; t.source = 'project'; }
      });
      toast('Task updated: ' + hit.title + (pulled ? ' — due ' + due + ', 2 days before the tender closes' : ''), 'success', pulled ? 7000 : 5000);
      return;
    }

    if (action.action === 'add_task') {
      const linked = action.targetProject ? findProject(action.targetProject) : null;
      const t = normalizeTask({
        title: action.title || action.name || transcript, createdByName: me && me.name,
        assignees: [action.assignee, ...(Array.isArray(action.attendees) ? action.attendees : [])].filter(Boolean).length ? [action.assignee, ...(Array.isArray(action.attendees) ? action.attendees : [])].filter(Boolean) : ((me && me.name) ? [me.name] : []),
        due: action.due || '', priority: action.priority || 'normal', source: linked ? 'project' : 'manual',
        projectId: linked ? linked.id : null, pipeline: linked ? linked.pipeline : null,
        order: nextTaskOrder(d.tasks),
      }, d.pipelines);
      if (!t) { toast('Couldn’t add that task — it needs a title.', 'error', 6000); return; }
      const cl = clampToTender(linked, t.due);        // on a tender, the person must finish 2 days before it closes
      t.due = cl.date;
      commit(x => { x.tasks.push(t); addMissingPeople(x, t.assignees, rosterNames); });
      toast('Task added: ' + t.title + (linked ? ' (' + linked.name + ')' : '') + (cl.moved ? ' — due ' + cl.date + ', 2 days before the tender closes' : ''), 'success', cl.moved ? 7000 : 5000);
      return;
    }

    // The ledger works in tasks only; old stage / next-step actions become a task on that project.
    if (action.action === 'update_stage' || action.action === 'set_next_step') {
      const target = findProject(action.targetProject || action.name);
      if (!target) { toast('Couldn’t find a project matching “' + (action.targetProject || action.name || '?') + '”.', 'error', 7000); return; }
      const title = String(action.nextStep || '').trim();
      if (!title) { toast('Stages and steps are gone — ask me to add a task instead.', null, 6000); return; }
      commit(x => {
        const t = normalizeTask({ title, assignee: action.assignee || target.assignee || '', due: clampToTender(target, action.nextDue || '').date, projectId: target.id, pipeline: target.pipeline, source: 'project', order: nextTaskOrder(x.tasks) }, x.pipelines);
        if (t) x.tasks.push(t);
      });
      toast('Task added to ' + target.name, 'success', 5000);
      return;
    }
    toast(action.summary || 'Done.');
  }, [commit, toast, view, me, roster]);

  const value = useMemo(() => ({
    doc, commit, view, setView, expandedId, setExpandedId, ownerFocus, setOwnerFocus, pipeFilter, setPipeFilter, reloadDoc: cloudLoad, sync, blockers, me, team, above, refreshTeam,
    whatsappTo, phoneOf, notifyTask, calendarAdd, openProject, applyVoiceAction,
  }), [doc, commit, view, expandedId, ownerFocus, pipeFilter, sync, me, team, above, refreshTeam, whatsappTo, phoneOf, roster, notifyTask, calendarAdd, openProject, applyVoiceAction]);

  return <LedgerCtx.Provider value={value}>{children}</LedgerCtx.Provider>;
}
