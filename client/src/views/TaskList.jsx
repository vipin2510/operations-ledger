import { useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';
import { CalendarButton } from '../components/CalendarButton.jsx';
import { Icon } from '../components/Icon.jsx';
import { WhatsAppButton } from '../components/WhatsAppButton.jsx';
import { can } from '../lib/perms.js';
import { formatDueDate, fmtWhen, asMeList } from '../lib/format.js';
import { Who, More } from '../components/Who.jsx';
import { markDone, markOpen, seenOf } from '../lib/model.js';

const PRIO_LABEL = { high: 'High', normal: 'Normal', low: 'Low' };
const NEXT_PRIO = { low: 'normal', normal: 'high', high: 'low' };

// "✓ done by X · 26 Dec, 3:45 pm", or who has / hasn't opened it yet.
const trail = (t, me) => {
  if (t.status === 'done') return t.doneBy ? '✓ done by ' + t.doneBy + (t.doneAt ? ' · ' + fmtWhen(t.doneAt) : '') : '';
  const who = t.assignees || [];
  if (!who.length) return '';
  const unseen = who.filter(a => !seenOf(t, a));
  return unseen.length ? '○ not opened by ' + asMeList(unseen, me).join(', ') : '👁 seen';
};

export function TaskList({ tasks }) {
  const { doc, commit, calendarAdd, me } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const deleteTask = useDeleteTask();
  const cal = useTaskCalendar();
  const [showDone, setShowDone] = useState(true);      // finished tasks stay visible at the bottom, struck through
  const [dragOver, setDragOver] = useState(null);
  const dragId = useRef(null);

  const byOrder = (x, y) => (x.order || 0) - (y.order || 0) || (x.due || '9999').localeCompare(y.due || '9999');
  const open = tasks.filter(t => t.status !== 'done');
  const done = tasks.filter(t => t.status === 'done').sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
  const bucket = { overdue: [], today: [], upcoming: [], none: [] };
  open.forEach(t => {
    const d = t.due ? formatDueDate(t.due) : null;
    if (!d) bucket.none.push(t);
    else if (d.status === 'overdue') bucket.overdue.push(t);
    else if (d.status === 'today') bucket.today.push(t);
    else bucket.upcoming.push(t);
  });
  Object.values(bucket).forEach(a => a.sort(byOrder));

  const toggleTask = async t => {
    if (t.status === 'done') {
      commit(d => { const x = d.tasks.find(q => q.id === t.id); markOpen(x); });
      return;
    }
    let reason = null;
    const dd = t.due ? formatDueDate(t.due) : null;
    if (dd && dd.status === 'overdue') {
      reason = await dialog.prompt({ title: 'Why was it delayed?', message: 'This task is overdue. A delay reason is required to complete it.', placeholder: 'Reason for the delay', required: true, confirmLabel: 'Complete task' });
      if (reason == null || !reason.trim()) { toast('A delay reason is required to complete an overdue task.', null, 5000); return; }
    }
    commit(d => {
      const x = d.tasks.find(q => q.id === t.id);
      if (reason) x.delayReason = reason.trim().slice(0, 300);
      markDone(x, me);
    });
    if (await dialog.confirm({ title: 'Task completed ✓', message: 'Add a follow-up task?', confirmLabel: 'Add follow-up', cancelLabel: 'Not now' })) openModal('task', { follow: { ...t, status: 'done' } });
    else toast('Task completed.', 'success');
  };

  const reorder = (draggedId, targetId) => {
    if (!draggedId || draggedId === targetId) return;
    commit(d => {
      const arr = d.tasks;
      const di = arr.findIndex(t => t.id === draggedId);
      if (di < 0) return;
      const [x] = arr.splice(di, 1);
      const ti = arr.findIndex(t => t.id === targetId);
      arr.splice(ti < 0 ? arr.length : ti, 0, x);
      arr.forEach((t, i) => { t.order = i + 1; });
    });
  };

  const row = t => {
    const p = t.projectId ? doc.projects.find(x => x.id === t.projectId) : null;
    const d = t.due ? formatDueDate(t.due) : null;
    const isDone = t.status === 'done';
    const who = (t.assignees || []).length ? <span>👤 <Who names={t.assignees} me={me} /></span> : '';
    const meta = [t.createdByName && 'Owner: ' + t.createdByName, who, t.mkind ? (t.mkind === 'visit' ? 'Visit' : 'Meet') + (t.mgroup ? ' · ' + t.mgroup : '') : (t.source === 'meeting' && 'from meeting'), trail(t, me)].filter(Boolean);
    return (
      <div key={t.id} className={'task-row ' + (isDone ? 'done ' : '') + (dragOver === t.id ? 'drag-over' : '')} draggable={!isDone}
        onDragStart={e => { dragId.current = t.id; if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
        onDragEnd={() => { dragId.current = null; setDragOver(null); }}
        onDragOver={e => { if (isDone) return; e.preventDefault(); setDragOver(t.id); }}
        onDragLeave={() => setDragOver(o => (o === t.id ? null : o))}
        onDrop={e => { e.preventDefault(); setDragOver(null); reorder(dragId.current, t.id); }}>
        <span className="task-grip" title="Drag to reorder">⋮⋮</span>
        <button className={'task-check ' + (isDone ? 'checked' : '')} title={isDone ? 'Reopen' : 'Complete'} disabled={!c.editTask(t)} onClick={() => toggleTask(t)}>
          {isDone && <Icon name="check" />}
        </button>
        <div className="task-main">
          <div className="task-title">
            <span className={'prio prio-' + t.priority} title="Click to change priority"
              onClick={() => c.editTask(t) && commit(x => { const q = x.tasks.find(k => k.id === t.id); q.priority = NEXT_PRIO[q.priority] || 'normal'; })}>{PRIO_LABEL[t.priority]}</span>
            {t.title}
            <span className={'pj-tag' + (p ? '' : ' gen')} title={p ? 'Project: ' + p.name : 'Not linked to a project'}>{p ? p.name : 'General'}</span>
          </div>
          {(meta.length > 0 || t.delayReason) && (
            <div className="task-meta">{meta.map((m, i) => <span key={i}>{i ? ' · ' : ''}{m}</span>)}{t.delayReason && <>{meta.length ? ' · ' : ''}<span style={{ color: 'var(--red)' }}>delayed: {t.delayReason}</span></>}</div>
          )}
        </div>
        <div className={'ns-item-due ' + (t.due ? d.status : 'none')} title={t.due ? d.full : undefined}>{t.due ? d.text : 'No date'}</div>
        {t.status !== 'done' && <WhatsAppButton names={t.assignees} message={n => 'Hi ' + n + ', following up on: ' + t.title + (p ? ' — project "' + p.name + '"' : '') + (t.due ? ' (due ' + t.due + ')' : '') + '. Any update?'} />}
        <CalendarButton task={t} />
        {c.editTask(t) && <button className="chev" title="Edit" onClick={() => openModal('task', { editId: t.id })}><Icon name="pencil" /></button>}
        {c.deleteTask(t) && <button className="chev" title="Delete" onClick={() => deleteTask(t)}><Icon name="trash" /></button>}
      </div>
    );
  };
  const group = (label, arr, tone) => arr.length ? (
    <div className="ns-group">
      <div className="ns-group-head"><div className={'ns-group-name ' + (tone || '')}>{label}</div><div className="ns-group-count">{arr.length}</div></div>
      {arr.map(row)}
    </div>
  ) : null;

  const addToWholeCalendar = () => cal.addMany(tasks.filter(t => t.status !== 'done' && t.due), 'all');
  const addToCalendar = () => {
    cal.addMany(tasks.filter(t => t.status !== 'done' && t.due));
  };

  return (
    <>
      <div className="tl-bar">
        {done.length > 0 && <button className="btn-ghost" onClick={() => setShowDone(s => !s)}>{showDone ? 'Hide completed' : 'Completed (' + done.length + ')'}</button>}
        <button className="btn-secondary" title="Put these on your own Google Calendar" onClick={addToCalendar}><Icon name="calendar" /> Add to my calendar</button>
        <button className="btn-secondary" title="Put these on everyone's calendar who is on them, and the team calendar" onClick={addToWholeCalendar}><Icon name="calendar" /> Add to whole calendar</button>
      </div>
      <div className="nextsteps-wrap">
        {open.length === 0 && (done.length === 0
          ? <div className="ns-empty">No tasks here yet. Add one with “Add Task”. Drag the ⋮⋮ handle to reorder; click a priority chip to change it.</div>
          : <div className="ns-empty">All caught up — no open tasks. 🎉</div>)}
        {group('Overdue', bucket.overdue, 'overdue')}
        {group('Today', bucket.today, 'today')}
        {group('Upcoming', bucket.upcoming)}
        {group('No date', bucket.none)}
        {showDone && done.length > 0 && group('Completed', done)}
      </div>
    </>
  );
}
