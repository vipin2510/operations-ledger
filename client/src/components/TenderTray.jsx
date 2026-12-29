import { useTenderJobs } from '../context/TenderJobsContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from './Icon.jsx';

// Bottom-right box listing tenders being read in the background (or finished) — the ones you are not looking at in an open window.
export function TenderTray() {
  const { jobs, take, watching } = useTenderJobs();
  const { openModal } = useUI();
  const shown = jobs.filter(j => !watching.includes(j.ctx));
  if (!shown.length) return null;
  const open = j => {
    if (j.status !== 'done') return;
    if (j.ctx && j.ctx.startsWith('p:')) openModal('project', { editingId: j.ctx.slice(2), tenderJobId: j.id });
    else openModal('project', { pipeline: 'gem', tenderJobId: j.id });
  };
  return (
    <div className="tj-tray" aria-live="polite">
      {shown.map(j => (
        <div key={j.id} className={'tj-card ' + j.status}>
          <div className="tj-top">
            <Icon name="spark" />
            <b className="tj-name" title={j.name}>{j.name}</b>
            <button type="button" className="tj-x" aria-label="Dismiss" title="Dismiss" onClick={() => take(j.id)}>×</button>
          </div>
          {j.status === 'running' && <>
            <div className="tj-bar"><i style={{ width: Math.max(4, j.progress || 0) + '%' }} /></div>
            <div className="tj-step">{j.step || 'Working…'} <span>Keep working — this runs in the background.</span></div>
          </>}
          {j.status === 'done' && <div className="tj-step">Ready. <button type="button" className="btn-secondary tj-open" onClick={() => open(j)}>{j.ctx && j.ctx.startsWith('p:') ? 'Open the project' : 'Create the project'}</button></div>}
          {j.status === 'error' && <div className="tj-step err">{j.error}</div>}
        </div>
      ))}
    </div>
  );
}
