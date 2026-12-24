import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, formatDueDate, today } from '../lib/format.js';
import { STATUS_LABEL, nextTask } from '../lib/model.js';
import { useToast } from '../context/ToastContext.jsx';
import { DashboardInsights } from './DashboardInsights.jsx';
import { canSeeMoney } from '../lib/insights.js';
import { visiblePipelineKeys } from '../lib/perms.js';

const activate = fn => ({
  role: 'button', tabIndex: 0, onClick: fn,
  onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
});

const loadView = () => { try { return localStorage.getItem('ops_dash_view') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };

export function Dashboard() {
  const { doc, commit, setView, setExpandedId, openProject, me } = useLedger();
  const money = canSeeMoney(me);
  const toast = useToast();
  const { pipelines, projects } = doc;
  const [layout, setLayoutState] = useState(loadView);
  const setLayout = v => { setLayoutState(v); try { localStorage.setItem('ops_dash_view', v); } catch { /* private mode */ } };

  const byId = new Map(projects.map(p => [p.id, p]));

  // Open tasks, soonest due first (undated last).
  const openTasks = (doc.tasks || []).filter(t => t.status !== 'done')
    .map(t => ({ t, due: t.due ? formatDueDate(t.due) : null }))
    .sort((a, b) => (a.t.due || '9999-99-99').localeCompare(b.t.due || '9999-99-99') || (a.t.order || 0) - (b.t.order || 0));
  const overdueCount = openTasks.filter(x => x.due && x.due.status === 'overdue').length;
  const dueTodayCount = openTasks.filter(x => x.due && x.due.status === 'today').length;

  const finish = id => {
    commit(d => { const t = d.tasks.find(x => x.id === id); if (t) { t.status = 'done'; t.completedAt = today(); t.column = 'done'; } });
    toast('Task done.', 'success', 3000);
  };
  const jump = key => { setView(key); setExpandedId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // Projects list: most recently touched first.
  const listed = projects.slice().sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
  const list = layout === 'list';

  return (
    <>
    <div className="dash-toolbar">
      <div className="seg" role="group" aria-label="Dashboard layout">
        <button className={!list ? 'on' : ''} aria-pressed={!list} onClick={() => setLayout('grid')} title="Cards side by side">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg> Grid
        </button>
        <button className={list ? 'on' : ''} aria-pressed={list} onClick={() => setLayout('list')} title="One full-width list, nothing cut off">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /></svg> List
        </button>
      </div>
    </div>
    <div className={'dash-row' + (list ? ' dash-list' : '')}>
      {/* ── Card 1: projects  ── */}
      <section className="dash-card">
        <div className="dash-card-head">
          <div className="dash-card-title">Projects</div>
          <div className="dash-card-meta">{projects.length} total</div>
        </div>
        <div className="dl-list">
          {listed.map(p => {
            const nt = nextTask(doc, p.id);
            return (
              <div className="dl-row" key={p.id} {...activate(() => openProject(p.id))}>
                <div className="dl-main" title={p.name + (p.client ? ' · ' + p.client : '')}>
                  <span className="dl-name">{p.name}</span>
                  {p.client && <span className="dl-sub">{p.client}</span>}
                  {list && nt && <span className="dl-next">Next: {nt.title}</span>}
                </div>
                <span className={'status-chip s-' + p.status}>{STATUS_LABEL[p.status]}</span>
                {money && <span className="dl-end">{formatINR(p.value)}</span>}
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Card 2: next tasks ── */}
      <section className="dash-card">
        <div className="dash-card-head">
          <div className="dash-card-title">Next Tasks</div>
          <div className="dash-card-meta">
            {openTasks.length} open
            {overdueCount > 0 && <span className="dl-flag red"> · {overdueCount} overdue</span>}
            {dueTodayCount > 0 && <span className="dl-flag amber"> · {dueTodayCount} today</span>}
          </div>
        </div>
        <div className="dl-list">
          {openTasks.length === 0 && <div className="dl-empty">No open tasks. Add one from the <strong>+</strong> button.</div>}
          {openTasks.map(({ t, due }) => {
            const proj = t.projectId ? byId.get(t.projectId) : null;
            return (
              <div className="dl-row" key={t.id} {...activate(() => (proj ? openProject(proj.id) : setView('board')))}>
                <button className="task-check" title="Mark done" onClick={e => { e.stopPropagation(); finish(t.id); }} />
                <div className="dl-main" title={t.title + (proj ? ' — ' + proj.name : '')}>
                  <span className="dl-name">{t.title}</span>
                  {proj && <span className="dl-sub">{proj.name}</span>}
                </div>
                <span className="dl-owner">{(t.assignees || []).join(', ') || 'Unassigned'}</span>
                <span className={'ns-item-due ' + (due ? due.status : 'none')} title={due ? due.full : undefined}>{due ? due.text : 'No date'}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Card 3: pipelines ── */}
      <section className="dash-card">
        <div className="dash-card-head">
          <div className="dash-card-title">Pipelines</div>
          <div className="dash-card-meta">click to open</div>
        </div>
        <div className="dl-list">
          {visiblePipelineKeys({ pipelines, projects }, me).map(key => {
            const pipe = pipelines[key];
            const inPipe = projects.filter(p => p.pipeline === key);
            const act = inPipe.filter(p => p.status !== 'completed');
            const val = inPipe.reduce((s, p) => s + (Number(p.value) || 0), 0);
            return (
              <div className="dl-row" key={key} {...activate(() => jump(key))}>
                <span className="dl-icon"><Icon name={pipe.icon} /></span>
                <div className="dl-main"><span className="dl-name">{pipe.label}</span></div>
                <span className="dl-sub dl-count">{act.length}/{inPipe.length} active</span>
                {money && <span className="dl-end">{formatINR(val)}</span>}
              </div>
            );
          })}
        </div>
      </section>
    </div>
    <DashboardInsights />
    </>
  );
}
