import { useLedger } from '../context/LedgerContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, formatDueDate, today } from '../lib/format.js';
import { getHealth, firstOpenStep, syncPrimaryStep, normalizeStep, STATUS_LABEL } from '../lib/model.js';
import { useToast } from '../context/ToastContext.jsx';
import { DashboardInsights } from './DashboardInsights.jsx';
import { canSeeMoney } from '../lib/insights.js';

const activate = fn => ({
  role: 'button', tabIndex: 0, onClick: fn,
  onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
});

export function Dashboard() {
  const { doc, commit, setView, setExpandedId, openProject, me } = useLedger();
  const money = canSeeMoney(me);
  const toast = useToast();
  const { pipelines, projects } = doc;

  const all = projects.map(p => ({ p, h: getHealth(p, pipelines) }));
  const totalValue = projects.reduce((s, p) => s + (Number(p.value) || 0), 0);
  const activeCount = all.filter(x => !x.h.isComplete).length;
  const closedCount = all.filter(x => x.h.isComplete).length;
  const closedValue = all.filter(x => x.h.isComplete).reduce((s, x) => s + (Number(x.p.value) || 0), 0);

  const withNext = all.filter(x => !x.h.isComplete && x.p.nextStep)
    .map(x => ({ ...x, due: x.p.nextDue ? formatDueDate(x.p.nextDue) : null }))
    .sort((a, b) => {
      if (!a.due && !b.due) return 0;
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due.diff - b.due.diff;
    });
  const overdueCount = withNext.filter(x => x.due && x.due.status === 'overdue').length;
  const dueTodayCount = withNext.filter(x => x.due && x.due.status === 'today').length;

  // Mark the project's current step done, then offer to set the next one.
  const completeNextStep = pid => {
    const p = projects.find(x => x.id === pid);
    if (!p || !firstOpenStep(p)) return;
    const next = window.prompt('Done ✓  Next step for "' + p.name + '" (leave blank if none):', '') ?? '';
    commit(d => {
      const q = d.projects.find(x => x.id === pid);
      const fo = firstOpenStep(q);
      if (!fo) return;
      fo.done = true; fo.doneAt = today();
      if (next.trim()) q.steps.push(normalizeStep({ text: next.trim(), assignee: q.assignee }));
      syncPrimaryStep(q);
      q.updatedAt = today();
    });
    toast(next.trim() ? 'Done — next step set.' : 'Step marked done.', 'success');
  };

  const jump = key => { setView(key); setExpandedId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // Projects list: most recently touched first.
  const listed = all.slice().sort((x, y) => (y.p.updatedAt || '').localeCompare(x.p.updatedAt || ''));

  return (
    <>
    <div className="dash-row">
      {/* ── Card 1: projects  ── */}
      <section className="dash-card">
          <div className="dash-card-head">
            <div className="dash-card-title">Projects</div>
            <div className="dash-card-meta">{projects.length} total</div>
          </div>
          <div className="dl-stats">
            <div className="dl-stat"><span>Total projects</span><b>{projects.length}</b></div>
            <div className="dl-stat"><span>Active</span><b>{activeCount}</b></div>
            {money && <div className="dl-stat"><span>Pipeline value</span><b>{formatINR(totalValue)}</b></div>}
            <div className="dl-stat"><span>Closed</span><b className={closedCount > 0 ? 'green' : ''}>{closedCount}</b></div>
            {money && <div className="dl-stat"><span>Closed value</span><b className={closedValue > 0 ? 'green' : ''}>{formatINR(closedValue)}</b></div>}
          </div>
          <div className="dl-list">
            {listed.map(({ p, h }) => (
              <div className="dl-row" key={p.id} {...activate(() => openProject(p.id))}>
                <div className="dl-main" title={p.name + (p.client ? ' · ' + p.client : '')}>
                  <span className="dl-name">{p.name}</span>
                  {p.client && <span className="dl-sub">{p.client}</span>}
                </div>
                {h.isStale && <span className="pl-tag amber" title={`Idle ${h.idleDays}d`}>Stuck {h.idleDays}d</span>}
                {h.missedSet.size > 0 && <span className="pl-tag red">{h.missedSet.size} missed</span>}
                <span className={'status-chip s-' + p.status}>{STATUS_LABEL[p.status]}</span>
                {money && <span className="dl-end">{formatINR(p.value)}</span>}
              </div>
            ))}
          </div>
        </section>

      {/* ── Card 2: next steps ── */}
      <section className="dash-card">
        <div className="dash-card-head">
          <div className="dash-card-title">Next Steps</div>
          <div className="dash-card-meta">
            {withNext.length} item{withNext.length === 1 ? '' : 's'}
            {overdueCount > 0 && <span className="dl-flag red"> · {overdueCount} overdue</span>}
            {dueTodayCount > 0 && <span className="dl-flag amber"> · {dueTodayCount} today</span>}
          </div>
        </div>
        <div className="dl-list">
          {withNext.length === 0 && <div className="dl-empty">No action items yet. Set <strong>Assigned To</strong> + <strong>Next Step</strong> on a project.</div>}
          {withNext.map(({ p, due }) => (
            <div className="dl-row" key={p.id} {...activate(() => openProject(p.id))}>
              <button className="task-check" title="Mark done & set the next step"
                onClick={e => { e.stopPropagation(); completeNextStep(p.id); }} />
              <div className="dl-main" title={p.nextStep + ' — ' + p.name}>
                <span className="dl-name">{p.nextStep}</span>
                <span className="dl-sub">{p.name}</span>
              </div>
              <span className="dl-owner">{p.assignee || 'Unassigned'}</span>
              <span className={'ns-item-due ' + (due ? due.status : 'none')}>{due ? due.text : 'No date'}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── Card 3: pipelines ── */}
      <section className="dash-card">
        <div className="dash-card-head">
          <div className="dash-card-title">Pipelines</div>
          <div className="dash-card-meta">click to open</div>
        </div>
        <div className="dl-list">
          {Object.keys(pipelines).map(key => {
            const pipe = pipelines[key];
            const list = all.filter(x => x.p.pipeline === key);
            const act = list.filter(x => !x.h.isComplete);
            const val = list.reduce((s, x) => s + (Number(x.p.value) || 0), 0);
            const avg = act.length ? Math.round(act.reduce((s, x) => s + x.h.progressPct, 0) / act.length) : 0;
            return (
              <div className="dl-row" key={key} {...activate(() => jump(key))}>
                <span className="dl-icon"><Icon name={pipe.icon} /></span>
                <div className="dl-main"><span className="dl-name">{pipe.label}</span></div>
                <span className="dl-sub dl-count">{act.length}/{list.length} active</span>
                <span className="dl-bar" title={'Avg progress ' + avg + '%'}><span style={{ width: avg + '%' }} /></span>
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
