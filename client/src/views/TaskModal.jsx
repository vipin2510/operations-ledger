import { useEffect, useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Modal, ModalHead, useAutoFocus, enterToSave } from '../components/Modal.jsx';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { MicButton } from '../components/MicButton.jsx';
import { isValidISO, newId, today, fmtWhen } from '../lib/format.js';
import { clampToTender, tenderLimit, normalizeTask, nextTaskOrder, allPeople, addMissingPeople, isAssignee, seenOf } from '../lib/model.js';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';
import { CalendarButton } from '../components/CalendarButton.jsx';
import { can } from '../lib/perms.js';

// Add / edit a task. `follow` pre-fills a follow-up to a completed task or a meeting.
export function TaskModal({ editId, follow }) {
  const { doc, commit, notifyTask, me, team, above, refreshTeam } = useLedger();
  useEffect(() => { refreshTeam && refreshTeam(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteTask = useDeleteTask();
  const { closeModal } = useUI();
  const toast = useToast();
  const t = editId ? doc.tasks.find(x => x.id === editId) : null;
  const pre = t || follow || null;
  const titleRef = useAutoFocus();

  // Opening a task you are assigned to marks it "seen" (the server stamps the real person and time; this is only the request).
  useEffect(() => {
    if (!t || !me || me.viewAs || !isAssignee(t, me) || seenOf(t, me.name)) return;
    commit(d => { const x = d.tasks.find(q => q.id === t.id); if (x) x.seen = [...(x.seen || []), { email: me.email, name: me.name, at: new Date().toISOString() }]; });
  }, [editId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Suggestions: your team (that you may assign to) first, then everyone in People and anyone already named on work. Each is tagged.
  const options = useMemo(() => {
    const seen = new Set(); const out = [];
    const push = (name, tag) => { const k = String(name || '').trim().toLowerCase(); if (!k || seen.has(k) || (above || []).some(a => a.toLowerCase() === k)) return; seen.add(k); out.push({ name: String(name).trim(), tag }); };
    (team || []).forEach(n => push(n, 'Team'));
    allPeople(doc).forEach(n => push(n, 'People'));
    return out;
  }, [team, above, doc]);
  const ownerName = t ? (t.createdByName || '') : (me && me.name) || '';
  const [title, setTitle] = useState(t?.title || '');
  const [assignees, setAssignees] = useState(t ? (t.assignees || []) : ((pre?.assignees || []).length ? pre.assignees : (me && me.name ? [me.name] : [])));   // a new task starts on you (remove or add people as needed)
  const [priority, setPriority] = useState(pre?.priority || 'normal');
  const [due, setDue] = useState(t?.due || '');
  const [projectId, setProjectId] = useState(pre?.projectId || '');

  const pickedProj = projectId ? doc.projects.find(p => p.id === projectId) : null;
  const tLimit = tenderLimit(pickedProj);
  const save = () => {
    const ttl = title.trim();
    if (!ttl) { toast('Task needs a title.'); return; }
    const who = assignees;
    const proj = projectId ? doc.projects.find(p => p.id === projectId) : null;
    const cl = clampToTender(proj, due);
    const dueISO = cl.date;
    if (cl.moved) toast('Due date set to ' + cl.date + ' — 2 days before the tender closes.', 'success', 5000);

    if (t) {
      const changed = who.length && who.join('|') !== (t.assignees || []).join('|');
      commit(d => {
        Object.assign(d.tasks.find(x => x.id === t.id), {
          title: ttl, assignees: who, priority, due: dueISO, projectId: projectId || null, pipeline: proj ? proj.pipeline : t.pipeline,
        });
        addMissingPeople(d, who, team);
      });
      if (changed) notifyTask({ ...t, title: ttl, assignees: who, priority, due: dueISO });
    } else {
      const nt = normalizeTask({
        id: newId(), title: ttl, assignees: who, priority, order: nextTaskOrder(doc.tasks), due: dueISO,
        projectId: projectId || null, pipeline: proj ? proj.pipeline : null,
        column: follow && follow.column, createdByName: me && me.name, source: (follow && follow.meetingId) ? 'meeting' : 'manual', createdAt: today(),
      }, doc.pipelines);
      commit(d => {
        d.tasks.push(nt);
        addMissingPeople(d, who, team);
        if (follow && follow.meetingId) {
          const m = d.meetings.find(x => x.id === follow.meetingId);
          if (m) m.taskIds = [...new Set([...(m.taskIds || []), nt.id])];
        }
      });
      if (who.length) notifyTask(nt);
    }
    closeModal();
    toast(t ? 'Task saved.' : 'Task added.', 'success');
  };

  return (
    <Modal onClose={closeModal}>
      <ModalHead eyebrow={t ? 'Edit task' : (follow && (follow.title || follow.meetingId) ? 'Follow-up task' : 'New task')} title={t ? 'Edit Task' : 'Add Task'} onClose={closeModal} />
      <div className="modal-body" onKeyDown={enterToSave(save)}>
        {follow && !t && follow.title && (
          <div style={{ fontSize: 11, color: 'var(--ink-3)', background: 'var(--paper-2)', padding: '7px 10px', borderRadius: 2 }}>
            Follow-up to completed task: <strong>{follow.title}</strong>
          </div>
        )}
        <div>
          <div className="label-row"><label className="field-label" htmlFor="tk_title">Task *</label><MicButton value={title} onText={setTitle} /></div>
          <input ref={titleRef} className="field-input" id="tk_title" value={title} maxLength={300} placeholder="What needs doing next" onChange={e => setTitle(e.target.value)} />
        </div>
        {ownerName && <div className="tk-owner">Owner: <b>{ownerName}</b>{!t && me && me.viewAs ? ' (your login — you are only viewing as ' + me.roleLabel + ')' : ''} <span style={{ color: 'var(--ink-4)' }}>— who created it. Assignees (below) are who it's given to; there can be several.</span></div>}
        <div>
          <label className="field-label" htmlFor="tk_assignees">Assigned to</label>
          <PeoplePicker id="tk_assignees" value={assignees} onChange={setAssignees} options={options} blocked={above || []} newLabel="as a new person (saved to People)" placeholder="Type a name — team or anyone else…" />
        </div>
        <div className="field-row">
          <div>
            <label className="field-label" htmlFor="tk_prio">Priority</label>
            <Select className="field-select" id="tk_prio" value={priority} onChange={e => setPriority(e.target.value)}>
              <option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option>
            </Select>
          </div>
          <div><label className="field-label" htmlFor="tk_due">Due</label><input className="field-input mono" id="tk_due" type="date" value={due} onChange={e => setDue(e.target.value)} />
            {tLimit && <div className="tn-hint">Tender closes {pickedProj.tender.closing} — due by {tLimit} (2 days before).</div>}</div>
        </div>
        <div>
          <label className="field-label" htmlFor="tk_project">For <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(a project, or leave as General)</span></label>
          <Select className="field-select" id="tk_project" value={projectId} onChange={e => { const id = e.target.value; setProjectId(id); const c = clampToTender(doc.projects.find(p => p.id === id), due); if (c.moved) setDue(c.date); }}>
            <option value="">General — not tied to a project</option>
            {doc.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
        {t && (
          <div className="tk-trail">
            {(t.assignees || []).map(a => { const s = seenOf(t, a); return <div key={a} className={s ? 'seen' : 'unseen'}>{s ? '👁 ' + a + ' saw it · ' + fmtWhen(s.at) : '○ ' + a + ' has not opened it yet'}</div>; })}
            {t.status === 'done' && <div className="done">✓ Completed{t.doneBy ? ' by ' + t.doneBy : ''}{t.doneAt ? ' · ' + fmtWhen(t.doneAt) : t.completedAt ? ' · ' + t.completedAt : ''}{t.delayReason ? ' · delayed: ' + t.delayReason : ''}</div>}
            {(t.history || []).length > 1 && <div className="hist">{t.history.slice(-6).map((h, i) => <span key={i}>{h.action === 'done' ? 'done' : 'reopened'} by {h.byName} · {fmtWhen(h.at)}</span>)}</div>}
          </div>
        )}
      </div>
      <div className="modal-foot">
        {t && can(me).deleteTask(t) && <button className="btn-danger" style={{ marginRight: 'auto' }} onClick={async () => { if (await deleteTask(t)) closeModal(); }}><Icon name="trash" /> Delete</button>}
        {t && <CalendarButton className="btn-ghost" label task={{ ...t, title: title.trim() || t.title, assignees, due: isValidISO(due) ? due : '' }} />}
        <button className="btn-ghost" onClick={closeModal}>Cancel</button>
        <button className="btn-primary" onClick={save}>{t ? 'Save' : 'Add'}</button>
      </div>
    </Modal>
  );
}
