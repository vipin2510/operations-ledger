import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { CalendarButton } from '../components/CalendarButton.jsx';
import { TenderView } from '../components/TenderPanel.jsx';
import { OemTab } from './OemTab.jsx';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { useDeleteProject } from '../lib/useDeleteProject.js';
import { formatINR, formatDueDate, today, asMe, asMeList, indianGroup, parseDigits } from '../lib/format.js';
import { can } from '../lib/perms.js';
import { clampToTender, markDone, STATUSES, STATUS_LABEL, projectTasks, normalizeTask, nextTaskOrder, allPeople } from '../lib/model.js';

// A project opened from the pipeline list: a panel from the right with two tabs — Tasks (the default) and Info (see, edit or add details).
function ProjectTasks({ project: p, canEdit }) {
  const { doc, commit, me } = useLedger();
  const deleteTask = useDeleteTask();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [who, setWho] = useState('');
  const [due, setDue] = useState('');
  const [open, setOpen] = useState(false);      // the fields appear only after tapping "Add a task"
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
    setTitle(''); setWho(''); setDue(''); setOpen(false);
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
      {canEdit && !open && <button className="btn-secondary pd-addtask" onClick={() => setOpen(true)}><Icon name="plus" /> Add a task</button>}
      {canEdit && open && (
        <div className="step-add-row">
          <input className="field-input" autoFocus placeholder="What needs doing? e.g. Get printing quote" maxLength={240} value={title}
            onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); setOpen(false); } }} />
          <input className="field-input" list="teamList" placeholder="Assign to" maxLength={120} value={who} onChange={e => setWho(e.target.value)} />
          <input className="field-input mono" type="date" value={due} onChange={e => setDue(e.target.value)} />
          <div className="pd-addbtns"><button className="btn-primary" onClick={add}><Icon name="plus" /> Add task</button><button className="btn-ghost" onClick={() => { setOpen(false); setTitle(''); setWho(''); setDue(''); }}>Cancel</button></div>
        </div>
      )}
    </>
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


// Info tab: the project's details, edited in place. Firms stay in the full editor (they decide the value).
function InfoTab({ project: p, canEdit }) {
  const { commit, me } = useLedger();
  const { openModal } = useUI();
  const toast = useToast();
  const c = can(me);
  const multi = (p.firms || []).length > 0;
  const start = () => ({ name: p.name, client: p.client || '', contact: p.contact || '', status: p.status, assignee: p.assignee || '', notes: p.notes || '', value: p.value ? String(p.value) : '', target: p.target ? String(p.target) : '' });
  const [f, setF] = useState(start);
  const [err, setErr] = useState(false);
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setErr(false); };
  const base = start();
  const dirty = Object.keys(base).some(k => String(f[k]) !== String(base[k]));
  const save = () => {
    if (!f.name.trim()) { setErr(true); return; }
    commit(d => {
      const q = d.projects.find(x => x.id === p.id); if (!q) return;
      Object.assign(q, { name: f.name.trim(), client: f.client.trim(), contact: f.contact.trim(), status: f.status, assignee: f.assignee.trim(), notes: f.notes.trim(), updatedAt: today() });
      if (c.money) { q.target = parseDigits(f.target); if (!multi) q.value = parseDigits(f.value); }
    });
    toast('Details saved.', 'success', 3000);
  };
  const Field = ({ label, children }) => <label className="pd-field"><span className="detail-label">{label}</span>{children}</label>;
  const ro = v => <div className="detail-value">{v || '—'}</div>;
  return (
    <div className="pd-info" onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canEdit && dirty) save(); }}>
      <Field label="Name">{canEdit ? <input className={'field-input' + (err ? ' err' : '')} maxLength={160} value={f.name} onChange={e => set('name', e.target.value)} /> : ro(p.name)}</Field>
      <Field label="Client / Department">{canEdit ? <input className="field-input" maxLength={160} value={f.client} onChange={e => set('client', e.target.value)} placeholder="Add the client" /> : ro(p.client)}</Field>
      <div className="pd-two">
        <Field label="Status">{canEdit ? <Select value={f.status} onChange={e => set('status', e.target.value)}>{STATUSES.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select> : ro(STATUS_LABEL[p.status])}</Field>
        <Field label="Owner">{canEdit ? <input className="field-input" list="teamList" maxLength={120} value={f.assignee} onChange={e => set('assignee', e.target.value)} placeholder="Owner on your side" /> : ro(asMe(p.assignee, me))}</Field>
      </div>
      <Field label="Contact">{canEdit ? <input className="field-input" maxLength={200} value={f.contact} onChange={e => set('contact', e.target.value)} placeholder="Name, phone or email" /> : ro(p.contact)}</Field>
      {multi && (
        <div className="pd-field"><span className="detail-label">Firm{p.firms.length > 1 ? 's' : ''}</span>
          <div className="detail-value">{p.firms.map((x, i) => <div key={i}>{x.firm || '—'} {c.money && <span className="pd-mono">{formatINR(x.value)}</span>}</div>)}</div></div>
      )}
      {c.money && (
        <div className="pd-two">
          <Field label={multi ? 'Value (total of firms)' : 'Value (₹)'}>{canEdit && !multi ? <input className="field-input mono" inputMode="numeric" value={indianGroup(f.value)} onChange={e => set('value', e.target.value.replace(/\D/g, ''))} placeholder="0" /> : ro(formatINR(p.value))}</Field>
          <Field label="Target (₹)">{canEdit ? <input className="field-input mono" inputMode="numeric" value={indianGroup(f.target)} onChange={e => set('target', e.target.value.replace(/\D/g, ''))} placeholder="0" /> : ro(p.target ? formatINR(p.target) : '')}</Field>
        </div>
      )}
      <Field label="Notes">{canEdit ? <textarea className="field-input" rows={4} maxLength={2000} value={f.notes} onChange={e => set('notes', e.target.value)} placeholder="Add notes, decisions, anything to remember…" /> : ro(p.notes)}</Field>
      {canEdit && <div className="pd-save"><button className="btn-primary" disabled={!dirty} onClick={save}><Icon name="save" /> Save details</button>{err && <span className="pd-err">Name cannot be empty.</span>}{dirty && !err && <span className="pd-hint">Unsaved changes</span>}</div>}

      <div className="pd-sep"><TeamEditor key={p.id + ':' + (p.members || []).join('|') + ':' + (p.requests || []).length} project={p} canEdit={canEdit} /></div>
      {p.tender && <div className="pd-sep"><div className="detail-label" style={{ color: 'var(--copper)' }}>Tender details</div><TenderView tender={p.tender} /></div>}
      <div className="pd-meta">Created {p.createdAt} · Updated {p.updatedAt}</div>
      {canEdit && <button className="btn-ghost pd-full" onClick={() => openModal('project', { editingId: p.id })}><Icon name="pencil" /> More options (firms, section, tender)…</button>}
    </div>
  );
}

export function ProjectDrawer({ project: p, onClose }) {
  const { doc, me } = useLedger();
  const c = can(me);
  const canEdit = c.editProject(p);
  const deleteProject = useDeleteProject();
  const [tab, setTab] = useState('tasks');
  const open = projectTasks(doc, p.id).length;
  // While the panel is open the page makes room for it (it sits beside the list, not over it).
  useEffect(() => { document.body.classList.add('pd-open'); return () => document.body.classList.remove('pd-open'); }, []);
  // Esc closes the panel — unless a dialog is open (it takes the key first).
  useEffect(() => {
    const onKey = e => { if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-overlay, .dlg-overlay, [role="dialog"]')) return; e.preventDefault(); onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <aside className="pd" role="complementary" aria-label={'Project: ' + p.name}>
        <div className="pd-head">
          <div className="pd-title"><div className="pd-name" title={p.name}>{p.name}</div>{p.client && <div className="pd-client">{p.client}</div>}</div>
          {c.deleteProject(p) && <button className="chev" title="Delete this project" aria-label={'Delete ' + p.name} onClick={async () => { await deleteProject(p); }}><Icon name="trash" /></button>}
          <button className="chev" aria-label="Close" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="pd-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>Tasks{open ? <span className="pd-n">{open}</span> : null}</button>
          <button role="tab" aria-selected={tab === 'oems'} className={tab === 'oems' ? 'on' : ''} onClick={() => setTab('oems')}>OEMs{(p.oems || []).length ? <span className="pd-n">{p.oems.length}</span> : null}</button>
          <button role="tab" aria-selected={tab === 'info'} className={tab === 'info' ? 'on' : ''} onClick={() => setTab('info')}>Info</button>
        </div>
        <div className="pd-body">
          {tab === 'tasks' ? <ProjectTasks project={p} canEdit={canEdit} /> : tab === 'oems' ? <OemTab project={p} canEdit={canEdit} /> : <InfoTab project={p} canEdit={canEdit} />}
        </div>
      </aside>
    </>
  );
}
