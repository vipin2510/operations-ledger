import { Fragment, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';
import { formatINR, formatDueDate, formatShort, today, isValidISO } from '../lib/format.js';
import { can } from '../lib/perms.js';
import { getHealth, STATUSES, STATUS_LABEL, normalizeStep, syncPrimaryStep, personByName, allPeople } from '../lib/model.js';
import { PeoplePicker } from '../components/PeoplePicker.jsx';

function StepRow({ project: p, step: s, canEdit }) {
  const { doc, commit, whatsappTo } = useLedger();
  const who = s.assignee || p.assignee || '';
  const prof = who ? personByName(doc.people, who) : null;
  const dd = (s.due && !s.done) ? formatDueDate(s.due) : null;
  const meta = [
    who ? '👤 ' + who : 'Unassigned',
    s.due ? (s.done ? s.due : dd.text) : '',
    (s.done && s.doneAt) ? 'done ' + s.doneAt : '',
  ].filter(Boolean).join(' · ');

  const edit = fn => commit(d => {
    const q = d.projects.find(x => x.id === p.id);
    fn(q, q.steps.find(x => x.id === s.id));
    syncPrimaryStep(q); q.updatedAt = today();
  });

  return (
    <div className={'step-row ' + (s.done ? 'done' : '')}>
      <button className={'task-check ' + (s.done ? 'checked' : '')} title={s.done ? 'Reopen step' : 'Mark done'} disabled={!canEdit}
        onClick={() => edit((q, st) => { st.done = !st.done; st.doneAt = st.done ? today() : null; })}>
        {s.done && <Icon name="check" />}
      </button>
      <div className="step-main"><div className="step-text">{s.text}</div><div className="step-meta">{meta}</div></div>
      {prof?.phone && !s.done && (
        <button className="chev" title={'WhatsApp ' + who}
          onClick={() => whatsappTo(who, 'Hi ' + who + ', regarding project "' + p.name + '": ' + s.text + (s.due ? '. Expected by ' + s.due : '') + '.')}>
          <IconDot name="whatsapp" size={14} color="#25D366" />
        </button>
      )}
      {canEdit && <button className="chev" title="Delete step" onClick={() => edit(q => { q.steps = q.steps.filter(x => x.id !== s.id); })}>
        <Icon name="trash" />
      </button>}
    </div>
  );
}

function StepAdder({ project: p }) {
  const { commit } = useLedger();
  const toast = useToast();
  const [text, setText] = useState('');
  const [who, setWho] = useState('');
  const [due, setDue] = useState('');
  const add = () => {
    if (!text.trim()) { toast('Type the step first.'); return; }
    commit(d => {
      const q = d.projects.find(x => x.id === p.id);
      q.steps = q.steps || [];
      q.steps.push(normalizeStep({ text: text.trim(), assignee: who.trim(), due: isValidISO(due) ? due : '' }));
      syncPrimaryStep(q); q.updatedAt = today();
    });
    setText(''); setWho(''); setDue('');
    toast('Step added.', 'success');
  };
  return (
    <div className="step-add-row">
      <input className="field-input" placeholder="Add a step — e.g. Get printing quote" maxLength={240} value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} />
      <input className="field-input" list="teamList" placeholder="Assign to" maxLength={120} value={who} onChange={e => setWho(e.target.value)} />
      <input className="field-input mono" type="date" value={due} onChange={e => setDue(e.target.value)} />
      <button className="btn-secondary" onClick={add}><Icon name="plus" /> Add step</button>
    </div>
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

// Who is on this project, pending requests for people ranked above whoever asked, and the link to the project's documentation.
function TeamEditor({ project: p, canEdit }) {
  const { doc, commit, openDoc } = useLedger();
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
        <button className="btn-ghost" onClick={() => openDoc(p.id)} title="Open this project's documentation"><Icon name="doc" /> Documentation{p.docs ? '' : ' (empty)'}</button>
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

function Detail({ project: p, health: h, stages }) {
  const { commit, setExpandedId, me } = useLedger();
  const c = can(me);
  const canEdit = c.editProject(p);
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const multi = p.firms && p.firms.length > 1;
  const open = (p.steps || []).filter(s => !s.done).length;

  const statusText = h.isComplete
    ? <span style={{ color: 'var(--green)', fontWeight: 600 }}>✓ Closed</span>
    : h.missedSet.size
      ? <span style={{ color: 'var(--red)', fontWeight: 600 }}>{h.missedSet.size} step(s) missed</span>
      : h.isStale
        ? <span style={{ color: 'var(--amber)', fontWeight: 600 }}>{h.idleDays}d idle</span>
        : <span>Active — at "{h.activeStage?.label || '—'}" ({h.progressPct}% complete)</span>;

  const del = async () => {
    if (!await dialog.confirm({ title: 'Delete this project?', message: `"${p.name}" will be removed. This cannot be undone.`, confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.projects = d.projects.filter(x => x.id !== p.id); });
    setExpandedId(null);
    toast('Project deleted.', 'success');
  };
  const remaining = stages.length - h.activeIdx;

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
      <div><div className="detail-label">Status</div><div className="detail-value">{statusText}</div></div>
      {c.money && <div><div className="detail-label">Value{multi ? ' (total)' : ''}</div><div className="detail-value" style={{ fontFamily: 'var(--mono)' }}>{formatINR(p.value)}</div></div>}
      {c.money && <div><div className="detail-label">Target</div><div className="detail-value" style={{ fontFamily: 'var(--mono)' }}>{p.target ? formatINR(p.target) : '—'}{p.target > 0 && p.value > 0 && <span style={{ color: 'var(--ink-4)', fontSize: 12 }}> · {Math.round(p.value / p.target * 100)}% of target</span>}</div></div>}
      <div><div className="detail-label">Created → Updated</div><div className="detail-value" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{p.createdAt} → {p.updatedAt}</div></div>
      <div>
        <div className="detail-label">Progress</div>
        <div style={{ marginTop: 4 }}>
          <div className="progress-bar"><div className="progress-bar-fill" style={{ width: h.progressPct + '%' }} /></div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-3)', marginTop: 4 }}>{h.progressPct}% — {remaining} stage{remaining === 1 ? '' : 's'} remaining</div>
        </div>
      </div>

      <div style={{ gridColumn: '1/-1', borderTop: '1px solid var(--line-soft)', paddingTop: 14 }}>
        {canEdit
          ? <OwnerEditor key={p.id + ':' + p.assignee} project={p} />
          : <div style={{ marginBottom: 10, fontSize: 13 }}><span className="detail-label" style={{ color: 'var(--copper)', marginRight: 10 }}>Owner</span>{p.assignee || '—'}</div>}
        <TeamEditor key={p.id + ':' + (p.members || []).join('|') + ':' + (p.requests || []).length} project={p} canEdit={canEdit} />
        <div className="detail-label" style={{ color: 'var(--copper)' }}>Steps{(p.steps || []).length ? ` (${open} open / ${p.steps.length})` : ''}</div>
        <div className="steps-list" style={{ margin: '8px 0' }}>
          {(p.steps || []).length
            ? p.steps.map(s => <StepRow key={s.id} project={p} step={s} canEdit={canEdit} />)
            : <div style={{ fontSize: 12, color: 'var(--ink-4)', padding: '4px 0' }}>No steps yet. Add the things that need doing for this project below — assign each to a person and ping them on WhatsApp.</div>}
        </div>
        {canEdit && <StepAdder project={p} />}
      </div>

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
  const pipe = doc.pipelines[pipelineKey];
  const stages = pipe.stages;
  const list = doc.projects.filter(p => p.pipeline === pipelineKey);

  if (!list.length) return <EmptyState pipeKey={pipelineKey} />;

  const cols = `28px minmax(220px, 1.5fr) minmax(170px, 1.2fr) repeat(${stages.length}, minmax(58px, 1fr)) ${c.money ? '88px 88px ' : ''}52px 32px`;
  const toggle = id => setExpandedId(expandedId === id ? null : id);

  const cycleStage = (pid, sid) => commit(d => {
    const p = d.projects.find(x => x.id === pid);
    const cur = p.stages?.[sid]?.status || 'pending';
    const next = cur === 'pending' ? 'in_progress' : cur === 'in_progress' ? 'done' : 'pending';
    p.stages = p.stages || {};
    if (next === 'pending') delete p.stages[sid];
    else p.stages[sid] = { status: next, date: next === 'done' ? today() : (p.stages[sid]?.date || today()) };
    p.updatedAt = today();
  });
  const cycleStatus = pid => commit(d => {
    const p = d.projects.find(x => x.id === pid);
    p.status = STATUSES[(STATUSES.indexOf(p.status) + 1) % STATUSES.length];
    p.updatedAt = today();
  });

  return (
    <>
      <div className="matrix-wrap">
        <div className="matrix-table">
          <div className="matrix-head" style={{ gridTemplateColumns: cols }}>
            <div className="head-cell left">#</div>
            <div className="head-cell left">Project</div>
            <div className="head-cell left">Next step</div>
            {stages.map(s => <div key={s.id} className="head-cell" title={s.full}>{s.label}</div>)}
            {c.money && <div className="head-cell right">Value</div>}
            {c.money && <div className="head-cell right">Target</div>}
            <div className="head-cell">Idle</div>
            <div />
          </div>

          {list.map((p, idx) => {
            const h = getHealth(p, doc.pipelines);
            const expanded = expandedId === p.id;
            const dueInfo = formatDueDate(p.nextDue);
            const canEdit = c.editProject(p);
            return (
              <Fragment key={p.id}>
                <div className={'matrix-row ' + (expanded ? 'expanded' : '')} data-row-id={p.id}
                  style={{ gridTemplateColumns: cols, animationDelay: Math.min(idx, 20) * 0.025 + 's' }}>
                  <div className="idx">{String(idx + 1).padStart(2, '0')}</div>
                  <div className="pm-cell" onClick={() => toggle(p.id)}>
                    <div className="proj-name" title={p.name + (p.client ? ' · ' + p.client : '')}>
                      <span className="pm-title">{p.name}</span>
                      <span className="pm-meta">
                      {p.client && <span className="pm-client">{p.client}</span>}
                      {(p.firms && p.firms.length > 1)
                        ? <span className="firm-chip" title={p.firms.map(f => f.firm + ' · ' + formatINR(f.value)).join('\n')}>{p.firms.length} firms</span>
                        : (p.firm ? <span className="firm-chip">{p.firm}</span> : null)}
                      <span className={'status-chip s-' + p.status} title={canEdit ? 'Click to change status' : 'Status'}
                        onClick={e => { e.stopPropagation(); if (canEdit) cycleStatus(p.id); }}>{STATUS_LABEL[p.status]}</span>
                      {h.missedSet.size > 0 && <span style={{ color: 'var(--red)' }} title="Has missed steps"><IconDot name="warn" size={14} /></span>}
                      {h.isComplete && <span style={{ color: 'var(--green)' }} title="Closed"><IconDot name="spark" size={14} /></span>}
                      </span>
                    </div>
                  </div>
                  <div className="pm-next" onClick={() => toggle(p.id)} title={[p.assignee, p.nextStep].filter(Boolean).join(' — ')}>
                    {(p.assignee || p.nextStep || dueInfo) ? (
                      <>
                        {p.assignee && <span className="pm-who">{p.assignee}</span>}
                        {p.nextStep && <span className="pm-step">{p.nextStep}</span>}
                        {dueInfo && <span className={'ns-item-due ' + dueInfo.status}>{dueInfo.text}</span>}
                      </>
                    ) : <span className="pm-none">—</span>}
                  </div>
                  {stages.map(stage => {
                    const obj = p.stages?.[stage.id];
                    const status = obj?.status || 'pending';
                    const missed = h.missedSet.has(stage.id);
                    let cls = 'stage-cell', icon, label;
                    if (missed) { cls += ' missed'; icon = 'warn'; label = 'MISSED'; }
                    else if (status === 'done') { cls += ' done'; icon = 'check'; label = formatShort(obj.date); }
                    else if (status === 'in_progress') { cls += ' in_progress'; icon = 'clock'; label = '···'; }
                    else { icon = 'circle'; label = '—'; }
                    return (
                      <button key={stage.id} className={cls} title={stage.full + (canEdit ? ' — click to cycle' : '')} disabled={!canEdit} onClick={() => cycleStage(p.id, stage.id)}>
                        <span className="stage-name">{stage.label}</span><span className="icon-dot"><Icon name={icon} /></span><span>{label}</span>
                      </button>
                    );
                  })}
                  {c.money && <div className="proj-value">{formatINR(p.value)}</div>}
                  {c.money && <div className="proj-value proj-target" title="Target for this project">{p.target ? formatINR(p.target) : '—'}</div>}
                  <div className={'idle-cell ' + (h.isComplete ? 'done' : (h.idleDays === null ? 'idle-none' : (h.isStale ? 'stale' : '')))}>
                    {h.isComplete ? 'DONE' : (h.idleDays === null ? '—' : h.idleDays + 'd')}
                  </div>
                  <button className="chev" aria-label="Toggle details" onClick={() => toggle(p.id)}>
                    <Icon name={expanded ? 'chevUp' : 'chevDown'} />
                  </button>
                </div>
                {expanded && <Detail project={p} health={h} stages={stages} />}
              </Fragment>
            );
          })}
        </div>
      </div>
      <div className="legend">
        <span className="legend-label">Legend:</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: 'var(--green-bg)', borderColor: 'var(--green-border)', color: 'var(--green)' }}><IconDot name="check" size={11} /></span> Done</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: 'var(--amber-bg)', borderColor: 'var(--amber-border)', color: 'var(--amber)' }}><IconDot name="clock" size={11} /></span> In progress</span>
        <span className="legend-item"><span className="legend-dot" style={{ color: 'var(--ink-5)' }}><IconDot name="circle" size={10} /></span> Pending</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: 'var(--red-bg)', borderColor: 'var(--red-border)', color: 'var(--red)' }}><IconDot name="warn" size={11} /></span> Missed step</span>
        <span style={{ color: 'var(--ink-4)', fontStyle: 'italic' }}>· Click any cell to cycle status.</span>
      </div>
    </>
  );
}
