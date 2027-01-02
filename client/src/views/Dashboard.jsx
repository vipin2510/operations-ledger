import { useState } from 'react';
import { usePrefs } from '../context/PrefsContext.jsx';
import { useLedger } from '../context/LedgerContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, formatDueDate, today, asMeList } from '../lib/format.js';
import { Who, More } from '../components/Who.jsx';
import { STATUS_LABEL, nextTask, markDone } from '../lib/model.js';
import { useToast } from '../context/ToastContext.jsx';
import { DashboardInsights } from './DashboardInsights.jsx';
import { canSeeMoney } from '../lib/insights.js';
import { visiblePipelineKeys, can } from '../lib/perms.js';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { CardFilter } from '../components/CardFilter.jsx';
import { filterTasks } from '../lib/cardFilters.js';

const EMPTY_FILTER = <div className="dl-empty">Nothing matches this filter.</div>;

const activate = fn => ({
  role: 'button', tabIndex: 0, onClick: fn,
  onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
});

export function Dashboard() {
  const { doc, commit, setView, setExpandedId, openProject, me } = useLedger();
  const money = canSeeMoney(me);
  const deleteTask = useDeleteTask();
  const c = can(me);
  const toast = useToast();
  const { pipelines, projects } = doc;
  const { prefs, setPref } = usePrefs();            // saved per person on the server
  const layout = prefs.dashView === 'list' ? 'list' : 'grid';
  const setLayout = v => setPref({ dashView: v });

  const [pf, setPf] = useState('latest');     // Projects card filter
  const [tf, setTf] = useState('all');        // Next Tasks card filter
  const byId = new Map(projects.map(p => [p.id, p]));

  // Open tasks, soonest due first (undated last).
  const openTasks = (doc.tasks || []).filter(t => t.status !== 'done')
    .map(t => ({ t, due: t.due ? formatDueDate(t.due) : null }))
    .sort((a, b) => (a.t.due || '9999-99-99').localeCompare(b.t.due || '9999-99-99') || (a.t.order || 0) - (b.t.order || 0));
  const overdueCount = openTasks.filter(x => x.due && x.due.status === 'overdue').length;
  const dueTodayCount = openTasks.filter(x => x.due && x.due.status === 'today').length;

  const finish = id => {
    commit(d => { const t = d.tasks.find(x => x.id === id); if (t) markDone(t, me); });
    toast('Task done.', 'success', 3000);
  };
  const jump = key => { setView(key); setExpandedId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // Projects list: most recently touched first.
  const listed = projects.slice().sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
  const list = layout === 'list';
  const shownProjects = pf === 'latest' ? listed : listed.filter(p => p.status === pf);
  const shownTasks = filterTasks(openTasks, tf, today());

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
          <div className="dash-card-meta">{pf === 'latest' ? projects.length + ' total' : shownProjects.length + ' of ' + projects.length}</div>
        </div>
        <CardFilter label="Filter projects" value={pf} onChange={setPf} options={[['latest', 'Latest'], ['pipeline', 'In pipeline'], ['sanctioned', 'Sanctioned'], ['completed', 'Completed']]} />
        <div className="dl-list">
          {shownProjects.length === 0 && EMPTY_FILTER}
          {shownProjects.map(p => {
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
        <CardFilter label="Filter tasks" value={tf} onChange={setTf} options={[['all', 'All'], ['latest', 'Latest'], ['overdue', 'Overdue', overdueCount], ['today', 'Due today', dueTodayCount], ['week', 'This week']]} />
        <div className="dl-list">
          {openTasks.length === 0 && <div className="dl-empty">No open tasks. Add one from the <strong>+</strong> button.</div>}
          {openTasks.length > 0 && shownTasks.length === 0 && EMPTY_FILTER}
          {shownTasks.map(({ t, due }) => {
            const proj = t.projectId ? byId.get(t.projectId) : null;
            return (
              <div className="dl-row" key={t.id} {...activate(() => (proj ? openProject(proj.id) : setView('board')))}>
                <button className="task-check" title="Mark done" onClick={e => { e.stopPropagation(); finish(t.id); }} />
                <div className="dl-main" title={t.title + (proj ? ' — ' + proj.name : '')}>
                  <span className="dl-name">{t.title}</span>
                  <span className={'pj-tag' + (proj ? '' : ' gen')}>{proj ? proj.name : 'General'}</span>
                </div>
                <span className="dl-owner"><Who names={t.assignees} me={me} /></span>
                <span className={'ns-item-due ' + (due ? due.status : 'none')} title={due ? due.full : undefined}>{due ? due.text : 'No date'}</span>
                {c.deleteTask(t) && <button className="chev dl-del" title="Delete this task" aria-label={'Delete ' + t.title} onClick={e => { e.stopPropagation(); deleteTask(t); }}><Icon name="trash" /></button>}
              </div>
            );
          })}
        </div>
      </section>

    </div>
    <DashboardInsights list={list} />
    </>
  );
}
