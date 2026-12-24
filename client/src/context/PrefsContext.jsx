// Per-person preferences (keyboard shortcuts, dashboard layout, task view). The server keeps them per account, so they
// follow you to any browser or device; a local copy makes the page show the right thing instantly while it loads.
// Anything saved by older versions in this browser's localStorage is moved to the server the first time.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useLedger } from './LedgerContext.jsx';
import { api } from '../lib/api.js';

const PrefsCtx = createContext({ prefs: {}, setPref: () => {}, ready: true });
export const usePrefs = () => useContext(PrefsCtx);

const cacheKey = email => 'ops_prefs:' + email;
const readCache = email => { try { const o = JSON.parse(localStorage.getItem(cacheKey(email)) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const writeCache = (email, p) => { try { localStorage.setItem(cacheKey(email), JSON.stringify(p)); } catch { /* private mode */ } };

// What older versions kept in this browser.
function legacy(email) {
  const out = {};
  try {
    const d = localStorage.getItem('ops_dash_view'); if (d) out.dashView = d === 'list' ? 'list' : 'grid';
    const t = localStorage.getItem('ops_task_view'); if (t) out.taskView = t === 'list' ? 'list' : 'board';
    const s = JSON.parse(localStorage.getItem('ops_shortcuts:' + email) || 'null'); if (Array.isArray(s) && s.length) out.shortcuts = s;
  } catch { /* ignore */ }
  return out;
}

export function PrefsProvider({ children }) {
  const { phase } = useAuth();
  const { me } = useLedger();
  const email = ((me && me.email) || 'local').toLowerCase();
  const [prefs, setPrefs] = useState(() => readCache(email));
  const [ready, setReady] = useState(false);
  const pending = useRef({});
  const timer = useRef(null);
  const emailRef = useRef(email); emailRef.current = email;

  const flush = useCallback(async () => {
    const body = pending.current; pending.current = {}; timer.current = null;
    if (!Object.keys(body).length) return;
    const r = await api('/api/prefs', { method: 'POST', body }).catch(() => null);
    if (!r || !r.ok) pending.current = { ...body, ...pending.current };      // try again with the next change
  }, []);

  // Load this person's preferences once we know who they are.
  useEffect(() => {
    if (phase !== 'open' || !me) return undefined;
    let dead = false;
    setPrefs(readCache(email));
    api('/api/prefs').then(r => {
      if (dead) return;
      const server = r.ok && r.data && typeof r.data === 'object' ? r.data : {};
      const old = { ...legacy(email), ...readCache(email) };      // older versions' values, and anything this browser has that the server never got
      const moved = Object.fromEntries(Object.entries(old).filter(([k]) => !(k in server)));
      const merged = { ...moved, ...server };
      setPrefs(merged); writeCache(email, merged); setReady(true);
      if (r.ok && Object.keys(moved).length) { pending.current = { ...pending.current, ...moved }; flush(); }
    }).catch(() => setReady(true));
    return () => { dead = true; };
  }, [phase, email, !!me]); // eslint-disable-line react-hooks/exhaustive-deps

  const setPref = useCallback(patch => {
    setPrefs(p => { const n = { ...p, ...patch }; writeCache(emailRef.current, n); return n; });
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 350);
  }, [flush]);

  useEffect(() => () => { clearTimeout(timer.current); if (Object.keys(pending.current).length) flush(); }, [flush]);

  return <PrefsCtx.Provider value={{ prefs, setPref, ready }}>{children}</PrefsCtx.Provider>;
}
