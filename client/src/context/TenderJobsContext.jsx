import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from './ToastContext.jsx';
import { useLedger } from './LedgerContext.jsx';

// Reading a tender takes a minute or two, so it runs as a background job on the server. This keeps track of the jobs you started
// (they survive a reload) and asks for their progress while they run — you carry on working in the meantime.
export const TenderJobsCtx = createContext(null);
const Ctx = TenderJobsCtx;
const POLL_MS = 2500;

export function TenderJobsProvider({ children }) {
  const { me } = useLedger();
  const toast = useToast();
  const key = 'ops_tender_jobs:' + ((me && me.email) || 'local');
  const [jobs, setJobs] = useState([]);                  // [{ id, name, ctx, status, step, progress, tender?, error? }]
  const [watching, setWatching] = useState([]);          // contexts that have an open panel showing the job themselves
  const told = useRef(new Set());

  // Pick up jobs started before a reload: local notes say where each one belongs, the server says how far it is.
  useEffect(() => {
    let alive = true;
    let saved = []; try { saved = JSON.parse(localStorage.getItem(key) || '[]'); } catch { saved = []; }
    api('/api/tender').then(r => {
      if (!alive || !r.ok || !Array.isArray(r.data.jobs)) return;
      const mine = new Map(saved.map(j => [j.id, j]));
      setJobs(r.data.jobs.filter(j => mine.has(j.id)).map(j => ({ ...j, ctx: mine.get(j.id).ctx })));
    });
    return () => { alive = false; };
  }, [key]);
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(jobs.map(j => ({ id: j.id, ctx: j.ctx })))); } catch { /* ignore */ }
  }, [jobs, key]);

  const running = jobs.some(j => j.status === 'running');
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(async () => {
      const live = jobs.filter(j => j.status === 'running');
      const got = await Promise.all(live.map(j => api('/api/tender?job=' + encodeURIComponent(j.id))));
      setJobs(cur => cur.map(j => {
        const i = live.findIndex(x => x.id === j.id);
        if (i < 0) return j;
        const r = got[i];
        if (r.status === 404) return { ...j, status: 'error', error: (r.data && r.data.error) || 'The job is gone. Upload the file again.' };
        if (!r.ok || !r.data.job) return j;                       // a hiccup — try again next time
        return { ...j, ...r.data.job, ctx: j.ctx };
      }));
    }, POLL_MS);
    return () => clearInterval(t);
  }, [running, jobs]);

  // Say so once when a job finishes while nobody is looking at it.
  useEffect(() => {
    jobs.forEach(j => {
      if (j.status === 'running' || told.current.has(j.id)) return;
      told.current.add(j.id);
      if (watching.includes(j.ctx)) return;
      if (j.status === 'done') toast('Tender “' + j.name + '” is read — open it from the box at the bottom right.', 'success', 8000);
      else toast('Reading “' + j.name + '” failed: ' + (j.error || 'unknown error'), 'error', 9000);
    });
  }, [jobs, watching, toast]);

  const start = useCallback(async (ctx, name, mime, data) => {
    const r = await api('/api/tender', { method: 'POST', body: { name, mime, data } });
    if (!r.ok || !r.data.job) return { ok: false, error: (r.data && r.data.error) || 'Could not start reading the tender.' };
    setJobs(cur => [...cur.filter(j => j.id !== r.data.job.id), { ...r.data.job, ctx }]);
    return { ok: true, job: r.data.job };
  }, []);
  const take = useCallback(id => setJobs(cur => cur.filter(j => j.id !== id)), []);
  const watch = useCallback(ctx => { setWatching(w => [...w, ctx]); return () => setWatching(w => { const i = w.indexOf(ctx); return i < 0 ? w : [...w.slice(0, i), ...w.slice(i + 1)]; }); }, []);

  const value = useMemo(() => ({ jobs, start, take, watch, watching }), [jobs, start, take, watch, watching]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTenderJobs() {
  const v = useContext(Ctx);
  // Outside the provider (tests, previews): no jobs, nothing to start.
  return v || { jobs: [], start: async () => ({ ok: false, error: 'Not available here.' }), take() {}, watch: () => () => {}, watching: [] };
}
