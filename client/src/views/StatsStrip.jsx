import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { IconDot } from '../components/Icon.jsx';
import { formatINR } from '../lib/format.js';
import { getHealth, STALE_DAYS } from '../lib/model.js';
import { can } from '../lib/perms.js';

export function StatsStrip({ pipelineKey }) {
  const { doc, me } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  if (!pipelineKey) return <div className="stats-strip" />;

  const list = doc.projects.filter(p => p.pipeline === pipelineKey);
  const health = list.map(p => getHealth(p, doc.pipelines));
  const total = list.length;
  const active = health.filter(h => !h.isComplete).length;
  const stuck = health.filter(h => h.isStale).length;
  const missed = health.filter(h => h.missedSet.size > 0).length;
  const value = list.reduce((s, p) => s + (Number(p.value) || 0), 0);
  const closed = total - active;
  const target = list.reduce((s, p) => s + (Number(p.target) || 0), 0);

  return (
    <div className="stats-strip">
      <div className="container">
        <div className="section-bar">
          <div className="section-bar-name">{doc.pipelines[pipelineKey].label}</div>
          {c.pipelines && <button className="btn-ghost" onClick={() => openModal('section', { editKey: pipelineKey })} title="Rename, edit stages, or delete this section">
            <IconDot name="gear" size={13} /> Edit section
          </button>}
        </div>
        <div className="ss-row">
          <span className="ss-item"><em>Active</em><b>{active}<small> of {total}</small></b></span>
          {c.money && <span className="ss-item"><em>Pipeline value</em><b>{formatINR(value)}</b></span>}
          {c.money && target > 0 && <span className="ss-item"><em>Target</em><b>{formatINR(target)}</b></span>}
          <span className="ss-item"><em>Stuck {STALE_DAYS}+d</em><b className={stuck > 0 ? 'amber' : ''}>{stuck}</b></span>
          <span className="ss-item"><em>Missed steps</em><b className={missed > 0 ? 'red' : ''}>{missed}</b></span>
          <span className="ss-item"><em>Closed</em><b className={closed > 0 ? 'green' : ''}>{closed}</b></span>
        </div>
      </div>
    </div>
  );
}
