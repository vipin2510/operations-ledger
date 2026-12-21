import { useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';
import { InfoTip } from '../components/InfoTip.jsx';
import { can } from '../lib/perms.js';
import { formatDueDate, today } from '../lib/format.js';
import { personByName } from '../lib/model.js';

const PRIO_LABEL = { high: 'High', normal: 'Normal', low: 'Low' };
const NEXT_PRIO = { low: 'normal', normal: 'high', high: 'low' };

export function Todos() {
  const { doc, commit, whatsappTo, calendarAdd, me } = useLedger();
  const c = can(me);
  const { openModal } = useUI();
  const toast = useToast();
  const [showDone, setShowDone] = useState(false);
  const [dragOver, setDragOver] = useState(null);
  const dragId = useRef(null);

  const byOrder = (x, y) => (x.order || 0) - (y.order || 0) || (x.due || '9999').localeCompare(y.due || '9999');
  const open = doc.tasks.filter(t => t.status !== 'done');
  const done = doc.tasks.filter(t => t.status === 'done').sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
  const bucket = { overdue: [], today: [], upcoming: [], none: [] };
  open.forEach(t => {
    const d = t.due ? formatDueDate(t.due) : null;
    if (!d) bucket.none.push(t);
    else if (d.status === 'overdue') bucket.overdue.push(t);
    else if (d.status === 'today') bucket.today.push(t);
    else bucket.upcoming.push(t);
  });
  Object.values(bucket).forEach(a => a.sort(byOrder));

  const toggleTask = t => {
    if (t.status === 'done') {
      commit(d => { const x = d.tasks.find(q => q.id === t.id); x.status = 'open'; x.completedAt = null; x.delayReason = null; });
      return;
    }
    let reason = null;
    const dd = t.due ? formatDueDate(t.due) : null;
    if (dd && dd.status === 'overdue') {
      reason = window.prompt('This task is overdue. Why was it delayed? (required)');
      if (reason == null || !reason.trim()) { toast('A delay reason is required to complete an overdue task.', null, 5000); return; }
    }
    commit(d => {
      const x = d.tasks.find(q => q.id === t.id);
      if (reason) x.delayReason = reason.trim().slice(0, 300);
      x.status = 'done'; x.completedAt = today();
    });
    if (window.confirm('Task completed ✓   Add a follow-up task?')) openModal('task', { follow: { ...t, status: 'done' } });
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

  const waTask = t => {
    const who = (t.assignees || []).find(a => personByName(doc.people, a)?.phone);
    if (!who) return;
    const p = t.projectId ? doc.projects.find(x => x.id === t.projectId) : null;
    whatsappTo(who, 'Hi ' + who + ', regarding: ' + t.title + (p ? ' — project "' + p.name + '"' : '') + (t.due ? '. Expected by ' + t.due : '') + '.');
  };

  const row = t => {
    const p = t.projectId ? doc.projects.find(x => x.id === t.projectId) : null;
    const d = t.due ? formatDueDate(t.due) : null;
    const isDone = t.status === 'done';
    const who = (t.assignees || []).length ? '👤 ' + t.assignees.join(', ') : '';
    const meta = [who, p && p.name, t.source === 'meeting' && 'from meeting'].filter(Boolean).join(' · ');
    const canWa = (t.assignees || []).some(a => personByName(doc.people, a)?.phone);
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
          </div>
          {(meta || t.delayReason) && (
            <div className="task-meta">{meta}{t.delayReason && <>{meta ? ' · ' : ''}<span style={{ color: 'var(--red)' }}>delayed: {t.delayReason}</span></>}</div>
          )}
        </div>
        <div className={'ns-item-due ' + (t.due ? d.status : 'none')}>{t.due ? d.text : 'No date'}</div>
        {canWa && <button className="chev" title="WhatsApp assignee about this" onClick={() => waTask(t)}><IconDot name="whatsapp" size={15} color="#25D366" /></button>}
        {c.editTask(t) && <button className="chev" title="Edit" onClick={() => openModal('task', { editId: t.id })}><Icon name="pencil" /></button>}
        {c.deleteTask(t) && <button className="chev" title="Delete" onClick={() => {
          if (!window.confirm('Delete task "' + t.title + '"?')) return;
          commit(x => { x.tasks = x.tasks.filter(k => k.id !== t.id); });
        }}><Icon name="trash" /></button>}
      </div>
    );
  };
  const group = (label, arr, tone) => arr.length ? (
    <div className="ns-group">
      <div className="ns-group-head"><div className={'ns-group-name ' + (tone || '')}>{label}</div><div className="ns-group-count">{arr.length}</div></div>
      {arr.map(row)}
    </div>
  ) : null;

  const addToCalendar = () => {
    const due = doc.tasks.filter(t => t.status !== 'done' && t.due);
    if (!due.length) { toast('No open tasks with a due date to add.'); return; }
    calendarAdd(due.map(t => ({ summary: 'Task: ' + t.title, description: (t.assignees || []).length ? ('Assigned: ' + t.assignees.join(', ')) : '', allDay: true, date: t.due })));
  };

  return (
    <>
      <div className="dash-section-head">
        <div className="dash-section-title">Todos & Tasks <InfoTip label="About todos">Todos are stand-alone things to do that aren’t a project yet — e.g. <strong>“Call Railtel”</strong> or <strong>“Ask Mayank sir about the Railtel project”</strong>. Project steps live inside each project, not here.</InfoTip></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {done.length > 0 && <button className="btn-ghost" onClick={() => setShowDone(s => !s)}>{showDone ? 'Hide completed' : 'Completed (' + done.length + ')'}</button>}
          <button className="btn-secondary" onClick={addToCalendar}><Icon name="calendar" /> Add to Calendar</button>
          {c.createTask && <button className="btn-primary" onClick={() => openModal('task', {})}><Icon name="plus" /> Add Task</button>}
        </div>
      </div>
      <div className="nextsteps-wrap">
        {open.length === 0 && (done.length === 0
          ? <div className="ns-empty">No stand-alone tasks yet. Add one with “Add Task”. Drag the ⋮⋮ handle to reorder; click a priority chip to change it.</div>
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
