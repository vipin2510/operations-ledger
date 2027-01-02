import { Fragment, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, formatDueDate, today, isValidISO, asMe, asMeList } from '../lib/format.js';
import { Who, More } from '../components/Who.jsx';
import { can } from '../lib/perms.js';
import { markDone, STATUSES, STATUS_LABEL } from '../lib/model.js';
import { useDeleteProject } from '../lib/useDeleteProject.js';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { ProjectDrawer } from './ProjectDrawer.jsx';

function EmptyState({ pipeKey }) {
  const { doc } = useLedger();
  const { openModal } = useUI();
  const pipe = doc.pipelines[pipeKey];
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={pipe.icon} /></div>
      <h3>No projects yet in {pipe.label}</h3>
      <p>Start by adding the engagements already in flight. A few suggestions from your current portfolio:</p>
      <div className="chips">{pipe.examples.map(e => <span key={e} className="chip">{e}</span>)}</div>
      <button className="btn-primary" onClick={() => openModal('project', { pipeline: pipeKey })}>
        <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        Add First Project
      </button>
    </div>
  );
}

export function Matrix({ pipelineKey }) {
  const { doc, commit, expandedId, setExpandedId, me, pipeFilter, setPipeFilter } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  const isAll = pipelineKey === 'all';
  const all = isAll ? doc.projects : doc.projects.filter(p => p.pipeline === pipelineKey);
  const openOf = p => (doc.tasks || []).filter(t => t.projectId === p.id && t.status !== 'done');
  const list = pipeFilter === 'active' ? all.filter(p => p.status !== 'completed')
    : pipeFilter === 'tasks' ? all.filter(p => openOf(p).length > 0)
    : pipeFilter === 'overdue' ? all.filter(p => openOf(p).some(t => t.due && t.due < today()))
    : pipeFilter === 'value' ? all.slice().sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0))
    : all;

  if (all.length && !list.length) return <div className="empty"><h3>No projects match this badge</h3><p>Nothing here is {pipeFilter === 'overdue' ? 'overdue' : pipeFilter === 'tasks' ? 'waiting on an open task' : 'active'} right now.</p><button className="btn-secondary" onClick={() => setPipeFilter('')}>Show all projects</button></div>;
  if (!list.length) return isAll ? <div className="empty"><h3>No projects yet</h3><p>Projects from every pipeline will show up here.</p></div> : <EmptyState pipeKey={pipelineKey} />;

  const deleteProject = useDeleteProject();
  const deleteTask = useDeleteTask();
  const tasksOf = p => (doc.tasks || []).filter(t => t.projectId === p.id)
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.due || '9999').localeCompare(b.due || '9999') || (Number(a.order) || 0) - (Number(b.order) || 0));
  const cols = `28px minmax(220px, 1.4fr) minmax(260px, 1.8fr) ${c.money ? '96px 96px ' : ''}64px`;
  const toggle = id => setExpandedId(expandedId === id ? null : id);

  const cycleStatus = pid => commit(d => {
    const p = d.projects.find(x => x.id === pid);
    p.status = STATUSES[(STATUSES.indexOf(p.status) + 1) % STATUSES.length];
    p.updatedAt = today();
  });
  const finishTask = id => commit(d => { const t = d.tasks.find(x => x.id === id); if (t) markDone(t, me); });

  return (
    <div className="matrix-wrap">
      <div className="matrix-table">
        <div className="matrix-head" style={{ gridTemplateColumns: cols }}>
          <div className="head-cell left">#</div>
          <div className="head-cell left">Project</div>
          <div className="head-cell left">Tasks</div>
          {c.money && <div className="head-cell right">Value</div>}
          {c.money && <div className="head-cell right">Target</div>}
          <div />
        </div>

        {list.map((p, idx) => {
          const expanded = expandedId === p.id;
          const canEdit = c.editProject(p);
          const mine = tasksOf(p);
          const nOpen = mine.filter(t => t.status !== 'done').length;
          const nLate = mine.filter(t => t.status !== 'done' && t.due && t.due < today()).length;
          return (
            <Fragment key={p.id}>
              <div className={'matrix-row ' + (expanded ? 'expanded selected' : '')} data-row-id={p.id}
                style={{ gridTemplateColumns: cols, animationDelay: Math.min(idx, 20) * 0.025 + 's' }}>
                <div className="idx">{String(idx + 1).padStart(2, '0')}</div>
                <div className="pm-cell" onClick={() => toggle(p.id)}>
                  <div className="proj-name" title={p.name + (p.client ? ' · ' + p.client : '')}>
                    <span className="pm-title">{p.name}</span>
                    <span className="pm-meta">
                      {isAll && doc.pipelines[p.pipeline] && <span className="firm-chip pipe-chip" title="Pipeline">{doc.pipelines[p.pipeline].label}</span>}
                      {p.client && <span className="pm-client">{p.client}</span>}
                      {(p.firms && p.firms.length > 1)
                        ? <span className="firm-chip" title={p.firms.map(f => f.firm + ' · ' + formatINR(f.value)).join('\n')}>{p.firms.length} firms</span>
                        : (p.firm ? <span className="firm-chip">{p.firm}</span> : null)}
                      <span className={'status-chip s-' + p.status} title={canEdit ? 'Click to change status' : 'Status'}
                        onClick={e => { e.stopPropagation(); if (canEdit) cycleStatus(p.id); }}>{STATUS_LABEL[p.status]}</span>
                    </span>
                  </div>
                </div>
                <div className="pm-next">
                  <span className="pm-count" onClick={() => toggle(p.id)}>{mine.length ? nOpen + ' open' + (mine.length - nOpen ? ' · ' + (mine.length - nOpen) + ' done' : '') : 'No tasks'}</span>
                  {nLate > 0 && <span className="ns-item-due overdue">{nLate} overdue</span>}
                  {c.createTask && <button className="pm-addtask" aria-label={'New task for ' + p.name}
                    onClick={() => openModal('task', { follow: { projectId: p.id, assignees: p.assignee ? [p.assignee] : [] } })}><Icon name="plus" /> Task</button>}
                </div>
                {c.money && <div className="proj-value">{formatINR(p.value)}</div>}
                {c.money && <div className="proj-value proj-target" title="Target for this project">{p.target ? formatINR(p.target) : '—'}</div>}
                <div className="pm-end">
                  {c.deleteProject(p) && <button className="chev pm-del" title="Delete this project" aria-label={'Delete ' + p.name} onClick={() => deleteProject(p)}><Icon name="trash" /></button>}
                  <button className="chev" aria-label="Open project details" onClick={() => toggle(p.id)}>
                    <Icon name="chevRight" />
                  </button>
                </div>
              </div>
              {mine.length > 0 && (
                <div className="pm-tasks" data-for={p.id}>
                  {mine.map(t => {
                    const dd = t.due ? formatDueDate(t.due) : null; const done = t.status === 'done';
                    return (
                      <div className={'pm-t' + (done ? ' done' : '')} key={t.id}>
                        <button className="task-check" aria-label={done ? 'Done' : 'Mark done: ' + t.title} disabled={!canEdit || done} onClick={() => finishTask(t.id)} />
                        <span className="pm-who"><Who names={t.assignees} me={me} /></span>
                        <span className="pm-t-title">{t.title}</span>
                        {dd && !done && <span className={'ns-item-due ' + dd.status}>{dd.text}</span>}
                        {c.deleteTask && c.deleteTask(t) && <button className="chev pm-t-del" aria-label={'Delete ' + t.title} onClick={() => deleteTask(t)}><Icon name="trash" /></button>}
                      </div>
                    );
                  })}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
      {(() => { const open = list.find(p => p.id === expandedId); return open ? <ProjectDrawer key={open.id} project={open} onClose={() => setExpandedId(null)} /> : null; })()}
    </div>
  );
}
