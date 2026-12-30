import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';
import { formatINR } from '../lib/format.js';
import { today } from '../lib/format.js';
import { can } from '../lib/perms.js';

// A clickable badge: press it to narrow the list below, press again to clear.
function Badge({ k, tone, icon, label, hint, now, set, children }) {
  const on = now === k;
  return (
    <button type="button" className={'ss-badge tone-' + tone + (on ? ' on' : '')} aria-pressed={on} title={hint + (on ? ' (click to clear)' : '')} onClick={() => set(on ? '' : k)}>
      <span className="ss-ic"><Icon name={icon} /></span><em>{label}</em><b>{children}</b>
    </button>
  );
}

export function StatsStrip({ pipelineKey }) {
  const { doc, me, pipeFilter, setPipeFilter } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  if (!pipelineKey) return <div className="stats-strip" />;

  const isAll = pipelineKey === 'all';
  const list = isAll ? doc.projects : doc.projects.filter(p => p.pipeline === pipelineKey);
  const ids = new Set(list.map(p => p.id));
  const open = (doc.tasks || []).filter(t => t.status !== 'done' && ids.has(t.projectId));
  const overdue = open.filter(t => t.due && t.due < today()).length;
  const total = list.length;
  const active = list.filter(p => p.status !== 'completed').length;
  const value = list.reduce((s, p) => s + (Number(p.value) || 0), 0);
  const target = list.reduce((s, p) => s + (Number(p.target) || 0), 0);

  return (
    <div className="stats-strip">
      <div className="container">
        <div className="section-bar">
          <div className="section-bar-name">{isAll ? 'All projects' : doc.pipelines[pipelineKey].label}</div>
          {!isAll && c.pipelines && <button className="btn-ghost" onClick={() => openModal('section', { editKey: pipelineKey })} title="Rename, edit stages, or delete this section">
            <IconDot name="gear" size={13} /> Edit section
          </button>}
        </div>
        <div className="ss-row">
          <Badge k="active" tone="green" icon="check" label="Active" hint="Show only the projects that are not completed" now={pipeFilter} set={setPipeFilter}>{active}<small> of {total}</small></Badge>
          {c.money && <Badge k="value" tone="copper" icon="building" label="Pipeline value" hint="Sort the projects by value, biggest first" now={pipeFilter} set={setPipeFilter}>{formatINR(value)}</Badge>}
          {c.money && target > 0 && <span className="ss-badge static tone-ink" title="Target for this section"><em>Target</em><b>{formatINR(target)}</b></span>}
          <Badge k="tasks" tone="ink" icon="list" label="Open tasks" hint="Show only the projects that have open tasks" now={pipeFilter} set={setPipeFilter}>{open.length}</Badge>
          <Badge k="overdue" tone={overdue > 0 ? 'red' : 'ink'} icon="warn" label="Overdue" hint="Show only the projects with an overdue task" now={pipeFilter} set={setPipeFilter}>{overdue}</Badge>
        </div>
      </div>
    </div>
  );
}
