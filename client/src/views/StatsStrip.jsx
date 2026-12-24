import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { IconDot } from '../components/Icon.jsx';
import { formatINR } from '../lib/format.js';
import { today } from '../lib/format.js';
import { can } from '../lib/perms.js';

export function StatsStrip({ pipelineKey }) {
  const { doc, me } = useLedger();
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
          <span className="ss-item"><em>Active</em><b>{active}<small> of {total}</small></b></span>
          {c.money && <span className="ss-item"><em>Pipeline value</em><b>{formatINR(value)}</b></span>}
          {c.money && target > 0 && <span className="ss-item"><em>Target</em><b>{formatINR(target)}</b></span>}
          <span className="ss-item"><em>Open tasks</em><b>{open.length}</b></span>
          <span className="ss-item"><em>Overdue</em><b className={overdue > 0 ? 'red' : ''}>{overdue}</b></span>
        </div>
      </div>
    </div>
  );
}
