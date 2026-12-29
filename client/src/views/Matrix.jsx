import { Fragment, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, formatDueDate, today, isValidISO, asMe, asMeList } from '../lib/format.js';
import { can } from '../lib/perms.js';
import { clampToTender, markDone, STATUSES, STATUS_LABEL, projectTasks, nextTask, normalizeTask, nextTaskOrder, allPeople } from '../lib/model.js';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { useDeleteProject } from '../lib/useDeleteProject.js';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';
import { CalendarButton } from '../components/CalendarButton.jsx';
import { TenderView } from '../components/TenderPanel.jsx';

function ProjectTasks({ project: p, canEdit }) {
  const { doc, commit, me } = useLedger();
  const deleteTask = useDeleteTask();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [who, setWho] = useState('');
  const [due, setDue] = useState('');
  const list = projectTasks(doc, p.id);
  const done = (doc.tasks || []).filter(t => t.projectId === p.id && t.status === 'done').length;
  const finish = id => commit(d => { const t = d.tasks.find(x => x.id === id); if (t) markDone(t, me); });
  const add = () => {
    if (!title.trim()) { toast('Type the task first.'); return; }
    commit(d => {
      const t = normalizeTask({ title: title.trim(), assignee: who.trim(), due: clampToTender(p, due).date, projectId: p.id, pipeline: p.pipeline, source: 'project', order: nextTaskOrder(d.tasks) }, d.pipelines);
      if (t) d.tasks.push(t);
      const q = d.projects.find(x => x.id === p.id); if (q) q.updatedAt = today();
    });
    setTitle(''); setWho(''); setDue('');
    toast('Task added.', 'success');
  };
  return (
    <>
      <div className="detail-label" style={{ color: 'var(--copper)' }}>Tasks{list.length || done ? ` (${list.length} open${done ? ' · ' + done + ' done' : ''})` : ''}</div>
      <div className="steps-list" style={{ margin: '8px 0' }}>
        {list.length ? list.map(t => {
          const dd = t.due ? formatDueDate(t.due) : null;
          return (
            <div className="step-row" key={t.id}>
              <button className="task-check" title="Mark done" disabled={!canEdit} onClick={() => finish(t.id)} />
              <div className="step-main"><div className="step-text">{t.title}</div>
                <div className="step-meta">{[(t.assignees || []).length ? '👤 ' + asMeList(t.assignees, me).join(', ') : 'Unassigned', dd ? dd.text : ''].filter(Boolean).join(' · ')}</div></div>
              <CalendarButton task={t} />
              {can(me).deleteTask(t) && <button className="chev" title="Delete task" aria-label={'Delete ' + t.title} onClick={() => deleteTask(t)}><Icon name="trash" /></button>}
            </div>
          );
        }) : <div style={{ fontSize: 12, color: 'var(--ink-4)', padding: '4px 0' }}>No open tasks for this project.</div>}
      </div>
      {canEdit && (
        <div className="step-add-row">
          <input className="field-input" placeholder="Add a task — e.g. Get printing quote" maxLength={240} value={title}
            onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} />
          <input className="field-input" list="teamList" placeholder="Assign to" maxLength={120} value={who} onChange={e => setWho(e.target.value)} />
          <input className="field-input mono" type="date" value={due} onChange={e => setDue(e.target.value)} />
          <button className="btn-secondary" onClick={add}><Icon name="plus" /> Add task</button>
        </div>
      )}
    </>
  );
}

function OwnerEditor({ project: p }) {
  const { commit } = useLedger();
  const [val, setVal] = useState(p.assignee);
  const [saved, setSaved] = useState(false);
  const save = () => {
    commit(d => { const q = d.projects.find(x => x.id === p.id); q.assignee = val.trim(); q.updatedAt = today(); });
    setSaved(true); setTimeout(() => setSaved(false), 900);
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
      <div className="detail-label" style={{ color: 'var(--copper)', margin: 0 }}>Owner</div>
      <input className="field-input" list="teamList" value={val} placeholder="Owner on your side" style={{ maxWidth: 220 }}
        onChange={e => setVal(e.target.value)} />
      <button className="quick-save-btn" style={{ padding: '6px 12px', ...(saved ? { background: 'var(--green)' } : null) }} disabled={saved} onClick={save}>
        <Icon name={saved ? 'check' : 'save'} /> {saved ? 'Saved' : 'Save owner'}
      </button>
    </div>
  );
}

// Who is on this project, and pending requests for people ranked above whoever asked.
function TeamEditor({ project: p, canEdit }) {
  const { doc, commit } = useLedger();
  const toast = useToast();
  const [members, setMembers] = useState(p.members || []);
  const dirty = members.join('|') !== (p.members || []).join('|');
  const save = () => { commit(d => { const q = d.projects.find(x => x.id === p.id); q.members = members; q.updatedAt = today(); }); };
  const approve = r => commit(d => { const q = d.projects.find(x => x.id === p.id); if (!q) return; q.members = [...new Set([...(q.members || []), r.name])]; });
  const dismiss = r => commit(d => { const q = d.projects.find(x => x.id === p.id); if (q) q.requests = (q.requests || []).filter(x => x.id !== r.id); });
  return (
    <div className="team-ed">
      <div className="team-row">
        <div className="detail-label" style={{ color: 'var(--copper)', margin: 0 }}>Team</div>
        {canEdit
          ? <div className="team-pick"><PeoplePicker value={members} onChange={setMembers} options={allPeople(doc)} placeholder="Add people to this project…" /></div>
          : <div className="team-chips">{(p.members || []).length ? p.members.map(m => <span className="firm-chip" key={m}>{m}</span>) : <span style={{ color: 'var(--ink-4)' }}>—</span>}</div>}
        {canEdit && <button className="quick-save-btn" style={{ padding: '6px 12px' }} disabled={!dirty} onClick={() => { save(); toast('Team updated.', 'success', 3000); }}><Icon name="save" /> Save team</button>}
      </div>
      {(p.requests || []).length > 0 && (
        <div className="team-reqs">
          {p.requests.map(r => (
            <div className="team-req" key={r.id}>
              <span><strong>{r.byName || 'Someone'}</strong> asked to add <strong>{r.name}</strong> — they rank above the asker.</span>
              {canEdit && <>
                <button className="btn-ghost" onClick={() => approve(r)}>Approve</button>
                <button className="btn-ghost" onClick={() => dismiss(r)}>Dismiss</button>
              </>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Detail({ project: p }) {
  const { commit, setExpandedId, me } = useLedger();
  const c = can(me);
  const canEdit = c.editProject(p);
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const multi = p.firms && p.firms.length > 1;
  const deleteProject = useDeleteProject();
  const del = () => deleteProject(p);

  return (
    <div className="row-detail">
      <div>
        <div className="detail-label">Firm{multi ? 's' : ''}</div>
        <div className="detail-value">
          {(p.firms && p.firms.length)
            ? p.firms.map((f, i) => <span key={i}>{i > 0 && <br />}{f.firm || '—'} {c.money && <span style={{ color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: 12 }}>{formatINR(f.value)}</span>}</span>)
            : (p.firm || '—')}
        </div>
      </div>
      <div><div className="detail-label">Contact</div><div className="detail-value">{p.contact || '—'}</div></div>
      <div><div className="detail-label">Status</div><div className="detail-value">{STATUS_LABEL[p.status]}</div></div>
      {c.money && <div><div className="detail-label">Value{multi ? ' (total)' : ''}</div><div className="detail-value" style={{ fontFamily: 'var(--mono)' }}>{formatINR(p.value)}</div></div>}
      {c.money && <div><div className="detail-label">Target</div><div className="detail-value" style={{ fontFamily: 'var(--mono)' }}>{p.target ? formatINR(p.target) : '—'}{p.target > 0 && p.value > 0 && <span style={{ color: 'var(--ink-4)', fontSize: 12 }}> · {Math.round(p.value / p.target * 100)}% of target</span>}</div></div>}
      <div><div className="detail-label">Created → Updated</div><div className="detail-value" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{p.createdAt} → {p.updatedAt}</div></div>
      <div style={{ gridColumn: '1/-1', borderTop: '1px solid var(--line-soft)', paddingTop: 14 }}>
        {canEdit
          ? <OwnerEditor key={p.id + ':' + p.assignee} project={p} />
          : <div style={{ marginBottom: 10, fontSize: 13 }}><span className="detail-label" style={{ color: 'var(--copper)', marginRight: 10 }}>Owner</span>{asMe(p.assignee, me) || '—'}</div>}
        <TeamEditor key={p.id + ':' + (p.members || []).join('|') + ':' + (p.requests || []).length} project={p} canEdit={canEdit} />
        <ProjectTasks project={p} canEdit={canEdit} />
      </div>

      {p.tender && (
        <div style={{ gridColumn: '1/-1', borderTop: '1px solid var(--line-soft)', paddingTop: 14 }}>
          <div className="detail-label" style={{ color: 'var(--copper)' }}>Tender details</div>
          <TenderView tender={p.tender} />
        </div>
      )}
      {p.notes && <div className="detail-notes"><div className="detail-label">Notes</div><div className="detail-value">{p.notes}</div></div>}
      <div className="detail-actions">
        {canEdit && <button className="btn-secondary" onClick={() => openModal('project', { editingId: p.id })}><Icon name="pencil" /> Edit Full</button>}
        {c.deleteProject(p) && <button className="btn-danger" onClick={del}><Icon name="trash" /> Delete</button>}
      </div>
    </div>
  );
}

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
  const { doc, commit, expandedId, setExpandedId, me } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  const isAll = pipelineKey === 'all';
  const list = isAll ? doc.projects : doc.projects.filter(p => p.pipeline === pipelineKey);

  if (!list.length) return isAll ? <div className="empty"><h3>No projects yet</h3><p>Projects from every pipeline will show up here.</p></div> : <EmptyState pipeKey={pipelineKey} />;

  const deleteProject = useDeleteProject();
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
          <div className="head-cell left">Next pending task</div>
          {c.money && <div className="head-cell right">Value</div>}
          {c.money && <div className="head-cell right">Target</div>}
          <div />
        </div>

        {list.map((p, idx) => {
          const expanded = expandedId === p.id;
          const canEdit = c.editProject(p);
          const nt = nextTask(doc, p.id);
          const dueInfo = nt && nt.due ? formatDueDate(nt.due) : null;
          const more = Math.max(0, projectTasks(doc, p.id).length - 1);
          return (
            <Fragment key={p.id}>
              <div className={'matrix-row ' + (expanded ? 'expanded' : '')} data-row-id={p.id}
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
                <div className="pm-next" title={nt ? nt.title : ''}>
                  {nt ? (
                    <>
                      <button className="task-check" title="Mark this task done" disabled={!canEdit} onClick={() => finishTask(nt.id)} />
                      <span className="pm-who">{asMeList(nt.assignees, me).join(', ') || 'Unassigned'}</span>
                      <span className="pm-step" onClick={() => toggle(p.id)}>{nt.title}</span>
                      {dueInfo && <span className={'ns-item-due ' + dueInfo.status} title={dueInfo.full}>{dueInfo.text}</span>}
                      {more > 0 && <span className="pm-more" title={more + ' more open task' + (more === 1 ? '' : 's')}>+{more}</span>}
                    </>
                  ) : <span className="pm-none" onClick={() => toggle(p.id)}>No pending task</span>}
                  {c.createTask && <button className="pm-addtask" title={'New task for ' + p.name} aria-label={'New task for ' + p.name}
                    onClick={() => openModal('task', { follow: { projectId: p.id, assignees: p.assignee ? [p.assignee] : [] } })}><Icon name="plus" /> Task</button>}
                </div>
                {c.money && <div className="proj-value">{formatINR(p.value)}</div>}
                {c.money && <div className="proj-value proj-target" title="Target for this project">{p.target ? formatINR(p.target) : '—'}</div>}
                <div className="pm-end">
                  {c.deleteProject(p) && <button className="chev pm-del" title="Delete this project" aria-label={'Delete ' + p.name} onClick={() => deleteProject(p)}><Icon name="trash" /></button>}
                  <button className="chev" aria-label="Toggle details" onClick={() => toggle(p.id)}>
                    <Icon name={expanded ? 'chevUp' : 'chevDown'} />
                  </button>
                </div>
              </div>
              {expanded && <Detail project={p} />}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
