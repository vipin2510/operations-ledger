import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Modal, ModalHead, useAutoFocus, enterToSave } from '../components/Modal.jsx';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { Select } from '../components/Select.jsx';
import { IconDot } from '../components/Icon.jsx';
import { api } from '../lib/api.js';
import { newId, today } from '../lib/format.js';
import { normalizeMeeting, normalizeTask, nextTaskOrder, allPeople, clampToTender } from '../lib/model.js';

// group: open with this chain already chosen; chainFrom: the standalone meeting this one continues (it joins the chain too).
export function MeetingModal({ editId, kind: kindProp, group: groupProp, chainFrom }) {
  const { doc, commit } = useLedger();
  const { closeModal } = useUI();
  const toast = useToast();
  const m = editId ? doc.meetings.find(x => x.id === editId) : null;
  const ref = useAutoFocus();
  const kind = m ? (m.kind || 'meet') : (kindProp === 'visit' ? 'visit' : 'meet');
  const visit = kind === 'visit';
  const groupNames = [...new Set(doc.meetings.filter(x => (x.kind || 'meet') === kind && x.group).map(x => x.group))];
  const [f, setF] = useState({
    title: m?.title || '', datetime: m?.datetime || '', location: m?.location || '',
    attendees: m?.attendees || [], agenda: m?.agenda || '', projectId: m?.projectId || '', group: m ? (m.group || '') : (groupProp || ''),
  });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  const save = () => {
    const title = f.title.trim();
    if (!title) { toast(visit ? 'Write the place you are visiting.' : 'Meeting needs a title.'); return; }
    const data = {
      title, datetime: f.datetime, location: f.location.trim(),
      attendees: f.attendees, agenda: f.agenda.trim(), projectId: f.projectId, kind, group: f.group.trim(),
    };
    if (m) commit(d => {
      Object.assign(d.meetings.find(x => x.id === m.id), data);
      // Renaming the group (or moving it) takes its follow-up todos along.
      const oldG = (m.group || '').trim().toLowerCase(), newG = data.group.toLowerCase();
      if (oldG && oldG !== newG && !d.meetings.some(x => x.id !== m.id && (x.kind || 'meet') === kind && (x.group || '').trim().toLowerCase() === oldG)) {
        d.tasks.forEach(t => { if (t.mkind === kind && (t.mgroup || '').trim().toLowerCase() === oldG) { if (data.group) t.mgroup = data.group; else { delete t.mkind; delete t.mgroup; } } });
      }
    });
    else {
      const nm = normalizeMeeting({ id: newId(), ...data, createdAt: today() });
      commit(d => {
        d.meetings.push(nm);
        // Continuing a standalone meeting: it becomes the first link of the chain, and any follow-ups it already had move into it.
        const src = chainFrom && data.group ? d.meetings.find(x => x.id === chainFrom) : null;
        if (src && !(src.group || '').trim()) {
          src.group = data.group;
          d.tasks.forEach(t => { if ((src.taskIds || []).includes(t.id) && !t.mgroup) { t.mkind = kind; t.mgroup = data.group; } });
        }
      });
    }
    closeModal();
    toast(m ? (visit ? 'Visit saved.' : 'Meeting saved.') : (visit ? 'Visit added.' : 'Meeting added.'), 'success');
  };

  return (
    <Modal onClose={closeModal}>
      <ModalHead eyebrow={m ? (visit ? 'Edit visit' : 'Edit meeting') : (visit ? 'New visit' : 'New meeting')} title={m ? (visit ? 'Edit Visit' : 'Edit Meeting') : (visit ? 'Add Visit' : 'Add Meeting')} onClose={closeModal} />
      <div className="modal-body" onKeyDown={enterToSave(save)}>
        <div><label className="field-label" htmlFor="mt_title">{visit ? 'Place *' : 'Title *'}</label>
          <input ref={ref} className="field-input" id="mt_title" value={f.title} maxLength={200} placeholder={visit ? 'e.g. Delhi' : 'e.g. Forest Dept — AI demo review'} onChange={set('title')} /></div>
        <div className="field-row">
          <div><label className="field-label" htmlFor="mt_dt">{visit ? 'When (past or future)' : 'Date & time'}</label><input className="field-input mono" id="mt_dt" type="datetime-local" value={f.datetime} onChange={set('datetime')} /></div>
          <div><label className="field-label" htmlFor="mt_loc">{visit ? 'Address / area (optional)' : 'Location'}</label><input className="field-input" id="mt_loc" value={f.location} maxLength={200} placeholder="e.g. Forest HQ / Google Meet" onChange={set('location')} /></div>
        </div>
        <div>
          <label className="field-label" htmlFor="mt_att">{visit ? 'People to meet there' : 'Attendees'}</label>
          <PeoplePicker id="mt_att" value={f.attendees} onChange={v => setF(p => ({ ...p, attendees: v }))} options={allPeople(doc)} placeholder="Type a name to search…" />
        </div>
        <div><label className="field-label" htmlFor="mt_proj">About which project <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional — on a tender, its action items are due 2 days before it closes)</span></label>
          <Select className="field-select" id="mt_proj" value={f.projectId} onChange={set('projectId')}>
            <option value="">— none —</option>
            {doc.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select></div>
        <div><label className="field-label" htmlFor="mt_agenda">{visit ? 'Purpose / notes' : 'Agenda'}</label><textarea className="field-textarea" id="mt_agenda" value={f.agenda} placeholder={visit ? 'Why you are going, what to carry…' : 'Points to cover…'} onChange={set('agenda')} /></div>
        <div><label className="field-label" htmlFor="mt_group">Chain / group <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional — {visit ? 'visits' : 'meetings'} with the same name here form one chain and stack together and share follow-up todos, e.g. “DFO for RAG”)</span></label>
          <input className="field-input" id="mt_group" list="mt_groups" value={f.group} maxLength={80} placeholder="Type a new group name or pick one" onChange={set('group')} />
          <datalist id="mt_groups">{groupNames.map(g => <option key={g} value={g} />)}</datalist></div>
      </div>
      <div className="modal-foot">
        <button className="btn-ghost" onClick={closeModal}>Cancel</button>
        <button className="btn-primary" onClick={save}>{m ? 'Save' : 'Add'}</button>
      </div>
    </Modal>
  );
}

// Send a transcript to the AI; store the summary and create tasks from the action items.
export function MeetingProcessModal({ id }) {
  const { doc, commit, notifyTask } = useLedger();
  const { closeModal } = useUI();
  const toast = useToast();
  const m = doc.meetings.find(x => x.id === id);
  const [text, setText] = useState(m?.transcript || '');
  const [busy, setBusy] = useState(false);
  if (!m) return null;

  const go = async () => {
    const t = text.trim();
    if (!t) { toast('Paste the transcript first.'); return; }
    setBusy(true);
    try {
      const r = await api('/api/meeting', { method: 'POST', body: { title: m.title, agenda: m.agenda, transcript: t, context: { today: today(), people: allPeople(doc) } } });
      if (!r.ok) throw new Error(r.data.error || ('Service error (' + r.status + ').'));
      // The project this meeting is about: the one chosen, else the only project whose name is in the title or agenda.
      const hay = (m.title + ' ' + (m.agenda || '')).toLowerCase();
      const named = doc.projects.filter(p => p.name.trim().length > 3 && hay.includes(p.name.trim().toLowerCase()));
      const proj = (m.projectId && doc.projects.find(p => p.id === m.projectId)) || (named.length === 1 ? named[0] : null);
      let pulled = 0;
      const newTasks = (Array.isArray(r.data.tasks) ? r.data.tasks : []).map((tk, i) => {
        const cl = clampToTender(proj, (tk && tk.due) || '', !!(tk && tk.assignee));      // on a tender, the person finishes 2 days before it closes
        if (cl.moved) pulled++;
        return normalizeTask({
          id: newId(), title: tk && tk.title, assignees: (tk && tk.assignee) ? [tk.assignee] : [],
          order: nextTaskOrder(doc.tasks) + i, due: cl.date, source: 'meeting', createdAt: today(),
          ...(proj ? { projectId: proj.id, pipeline: proj.pipeline } : {}),
          ...(m.group ? { mkind: 'meet', mgroup: m.group } : {}),
        }, doc.pipelines);
      }).filter(Boolean);
      commit(d => {
        const x = d.meetings.find(q => q.id === m.id);
        x.transcript = t;
        x.summary = String(r.data.summary || '');
        x.processedAt = new Date().toISOString();
        d.tasks.push(...newTasks);
        x.taskIds = [...new Set([...(x.taskIds || []), ...newTasks.map(n => n.id)])];
        if (proj && !x.projectId) x.projectId = proj.id;
      });
      newTasks.filter(n => n.assignees.length).forEach(notifyTask);
      closeModal();
      toast('Summarised + created ' + newTasks.length + ' task' + (newTasks.length === 1 ? '' : 's') + '.' + (pulled ? ' ' + pulled + ' due date' + (pulled === 1 ? '' : 's') + ' set to 2 days before the tender closes.' : ''), 'success', pulled ? 8000 : 6000);
    } catch (e) { toast(e.message, 'error', 7000); setBusy(false); }
  };

  return (
    <Modal onClose={closeModal}>
      <ModalHead eyebrow="Process with AI" title={m.title} onClose={closeModal} />
      <div className="modal-body">
        <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5 }}>Paste the meeting transcript or your rough notes. Claude (Haiku) writes a short summary and pulls out action items as tasks for you to keep.</div>
        <div><label className="field-label" htmlFor="mp_text">Transcript / notes</label>
          <textarea className="field-textarea" id="mp_text" style={{ minHeight: 160 }} value={text} onChange={e => setText(e.target.value)} /></div>
      </div>
      <div className="modal-foot">
        <button className="btn-ghost" onClick={closeModal}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={go}>{busy ? 'Processing…' : <><IconDot name="spark" size={13} /> Process</>}</button>
      </div>
    </Modal>
  );
}
