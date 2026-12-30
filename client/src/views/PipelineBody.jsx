import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { api } from '../lib/api.js';
import { Matrix } from './Matrix.jsx';
import { TenderReview } from './TenderReview.jsx';

// A pipeline's page. GeM Tenders gets two tabs: the projects, and the tenders Claude sent that wait to be kept or discarded.
export function PipelineBody({ pipelineKey }) {
  const { me } = useLedger();
  const may = pipelineKey === 'gem' && !!(me && me.perms && me.perms.projects && me.perms.projects.create);
  if (!may) return <Matrix pipelineKey={pipelineKey} />;
  return <GemTabs pipelineKey={pipelineKey} />;
}

function GemTabs({ pipelineKey }) {
  const [tab, setTab] = useState('projects');
  const [n, setN] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = first => { if (first === true || document.visibilityState !== 'hidden') api('/api/tender-inbox').then(r => { if (alive && r.ok) setN((r.data.items || []).filter(i => i.status === 'pending').length); }); };
    load(true); const id = setInterval(load, 30000);
    return () => { alive = false; clearInterval(id); };
  }, [tab]);
  return (
    <>
      <div className="tm-tabs gem-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'projects'} className={'tm-tab' + (tab === 'projects' ? ' on' : '')} onClick={() => setTab('projects')}>Projects</button>
        <button role="tab" aria-selected={tab === 'review'} className={'tm-tab' + (tab === 'review' ? ' on' : '')} onClick={() => setTab('review')}>
          Review from Claude{n ? <span className="tr-count">{n}</span> : null}
        </button>
      </div>
      {tab === 'projects' ? <Matrix pipelineKey={pipelineKey} /> : <TenderReview onCount={setN} />}
    </>
  );
}
