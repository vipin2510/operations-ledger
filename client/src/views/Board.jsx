import { useEffect, useMemo, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Who, More } from '../components/Who.jsx';
import { Select } from '../components/Select.jsx';
import { formatDueDate, fmtWhen, asMeList } from '../lib/format.js';
import { BOARD_COLUMNS, taskColumn, nextTaskOrder, markDone, markOpen, seenOf } from '../lib/model.js';
import { can } from '../lib/perms.js';
import { TaskList } from './TaskList.jsx';
import { useDeleteTask } from '../lib/useDeleteTask.js';
import { useTaskCalendar } from '../lib/useTaskCalendar.js';
import { CalendarButton } from '../components/CalendarButton.jsx';
import { WhatsAppButton } from '../components/WhatsAppButton.jsx';

const PRIO = { high: 'High', normal: 'Normal', low: 'Low' };
const lc = s => String(s || '').trim().toLowerCase();
const initials = n => String(n).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

export function Board() {
  const { doc, commit, me, ownerFocus, setOwnerFocus } = useLedger();
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const c = can(me);
  const [project, setProject] = useState('all');   // all | general | <project id>
  const [owner, setOwner] = useState('all');       // all | me | <name>
  const [dumpOpen, setDumpOpen] = useState(true);      // finished tasks stay visible below the board, struck through
  useEffect(() => { if (ownerFocus) { setOwner(ownerFocus); setProject('all'); setOwnerFocus(''); } }, [ownerFocus, setOwnerFocus]);
  const deleteTask = useDeleteTask();
  const { prefs, setPref } = usePrefs();            // saved per person on the server
  const mode = prefs.taskView === 'list' ? 'list' : 'board';
  const setMode = m => setPref({ taskView: m });
  const [over, setOver] = useState(null);
  const dragId = useRef(null);

  const projById = useMemo(() => new Map(doc.projects.map(p => [p.id, p])), [doc.projects]);
  const owners = useMemo(() => [...new Set([...doc.tasks.flatMap(t => t.assignees || []), ...doc.people.map(p => p.name)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [doc.tasks, doc.people]);

  const visible = doc.tasks.filter(t => {
    if (project === 'general' && t.projectId) return false;
    if (project !== 'all' && project !== 'general' && t.projectId !== project) return false;
    if (owner === 'me') return !!me && (t.assignees || []).some(a => lc(a) === lc(me.name));
    if (owner !== 'all') return (t.assignees || []).some(a => lc(a) === lc(owner));
    return true;
  });
  const byOrder = (x, y) => (x.order || 0) - (y.order || 0) || (x.due || '9999').localeCompare(y.due || '9999');
  const cols = BOARD_COLUMNS.map(col => ({ ...col, all: visible.filter(t => taskColumn(t) === col.id).sort(byOrder) }));
  const done = visible.filter(t => t.status === 'done').sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));

  const move = async (t, col) => {
    if (taskColumn(t) === col || !c.editTask(t)) return;
    let reason = null;
    if (col === 'done') {
      const dd = t.due ? formatDueDate(t.due) : null;
      if (dd && dd.status === 'overdue') {
        reason = await dialog.prompt({ title: 'Why was it delayed?', message: 'This task is overdue. A delay reason is required to complete it.', placeholder: 'Reason for the delay', required: true, confirmLabel: 'Complete task' });
        if (reason == null || !reason.trim()) { toast('A delay reason is required to complete an overdue task.', null, 5000); return; }
      }
    }
    commit(d => {
      const x = d.tasks.find(q => q.id === t.id);
      if (!x) return;
      x.column = col; x.order = nextTaskOrder(d.tasks);
      if (col === 'done') { markDone(x, me); if (reason) x.delayReason = reason.trim().slice(0, 300); }
      else markOpen(x);
    });
  };

  const dumpDone = e => { e.preventDefault(); setOver(null); const t = doc.tasks.find(x => x.id === dragId.current); dragId.current = null; if (t) move(t, 'done'); };
  const add = column => openModal('task', { follow: { ...(project !== 'all' && project !== 'general' ? { projectId: project } : {}), ...(column ? { column } : {}) } });
  const projectOptions = [{ v: 'all', l: 'All projects' }, { v: 'general', l: 'General (no project)' }, ...doc.projects.map(p => ({ v: p.id, l: p.name }))];

  return (
    <div className="kb-page">
      <div className="dash-section-head">
        <div className="dash-section-title">Todo</div>
        <div className="kb-filters">
          <Select value={project} onChange={e => setProject(e.target.value)} aria-label="Project filter">
            {projectOptions.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
          </Select>
          <Select value={owner} onChange={e => setOwner(e.target.value)} aria-label="Owner filter">
            <option value="all">Everyone</option>
            {me && <option value="me">Me</option>}
            {owners.map(n => <option key={n} value={n}>{n}</option>)}
          </Select>
          <div className="seg" role="group" aria-label="View">
            <button className={mode === 'board' ? 'on' : ''} aria-pressed={mode === 'board'} onClick={() => setMode('board')} title="Kanban board"><Icon name="board" /> Board</button>
            <button className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')} title="Todo list"><Icon name="list" /> List</button>
          </div>
          {c.createTask && <button className="btn-primary" onClick={() => add()}><Icon name="plus" /> Add Task</button>}
        </div>
      </div>

      {mode === 'list' ? <div className="tl-scroll"><TaskList tasks={visible} /></div> : <div className="kb">
        {cols.map(col => (
          <section key={col.id} className={'kb-col kb-' + col.id + (over === col.id ? ' over' : '')} aria-label={col.label}
            onDragOver={e => { if (dragId.current) { e.preventDefault(); setOver(col.id); } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(o => (o === col.id ? null : o)); }}
            onDrop={e => { e.preventDefault(); setOver(null); const t = doc.tasks.find(x => x.id === dragId.current); dragId.current = null; if (t) move(t, col.id); }}>
            <div className="kb-head"><span className="kb-dot" /><span className="kb-title">{col.label}</span><span className="kb-count">{col.all.length}</span>
              {c.createTask && <button className="kb-plus" title={'Add a task to ' + col.label} aria-label={'Add a task to ' + col.label} onClick={() => add(col.id)}><Icon name="plus" /></button>}
            </div>
            <div className="kb-cards">
              {col.all.length === 0 && <div className="kb-empty">Drop a task here</div>}
              {col.all.map(t => {
                const canEdit = c.editTask(t);
                const p = t.projectId ? projById.get(t.projectId) : null;
                const d = t.due ? formatDueDate(t.due) : null;
                const i = BOARD_COLUMNS.findIndex(x => x.id === col.id);
                const who = asMeList(t.assignees, me);
                return (
                  <article key={t.id} className={'kb-card kb-p-' + (t.priority || 'normal') + (canEdit ? ' can' : '')} draggable={canEdit}
                    onDragStart={e => { dragId.current = t.id; if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); } }}
                    onDragEnd={() => { dragId.current = null; setOver(null); }}
                    onClick={() => canEdit && openModal('task', { editId: t.id })}>
                    <div className="kb-top">
                      <span className={'kb-proj' + (p ? '' : ' gen')} title={p ? p.name : 'General'}>{p ? p.name : 'General'}</span>
                      {t.mkind && <span className={'mk-badge kb-kind ' + t.mkind} title={t.mgroup || ''}>{t.mkind === 'visit' ? 'Visit' : 'Meet'}</span>}
                      {t.priority !== 'normal' && <span className={'prio prio-' + t.priority}>{PRIO[t.priority]}</span>}
                    </div>
                    <div className="kb-text">{t.title}</div>
                    {t.delayReason && <div className="kb-delay">delayed: {t.delayReason}</div>}
                    <div className="kb-foot">
                      <span className="kb-avs" title={who.join(', ') || 'Unassigned'}>
                        {who.slice(0, 1).map(n => <span className="kb-av" key={n}>{initials(n)}</span>)}
                        {who.length > 1 && <More names={who} className="kb-av more">+{who.length - 1}</More>}
                        {!who.length && <span className="kb-av none">?</span>}
                      </span>
                      <span className="kb-who" title={(t.createdByName ? 'Owner: ' + t.createdByName + ' · ' : '') + 'Assigned to: ' + (who.join(', ') || 'nobody') + (who.length ? ' · ' + who.map(a => { const s = seenOf(t, a); return a + (s ? ' saw it ' + fmtWhen(s.at) : ' has not opened it'); }).join('; ') : '')}>{who.length ? who[0] : 'Unassigned'}</span>
                      {d && <span className={'ns-item-due ' + d.status} title={d.full}>{d.text}</span>}
                      <span className="kb-acts" onClick={e => e.stopPropagation()}>
                        <WhatsAppButton names={t.assignees} className="chev kb-act" stop message={n => 'Hi ' + n + ', following up on: ' + t.title + (t.due ? ' (due ' + t.due + ')' : '') + '. Any update?'} />
                        <CalendarButton task={t} className="chev kb-act" stop />
                        {canEdit && <button className="chev kb-act" title="Edit this task" aria-label={'Edit ' + t.title} onClick={() => openModal('task', { editId: t.id })}><Icon name="pencil" /></button>}
                        {c.deleteTask(t) && <button className="chev kb-act kb-del" title="Delete this task" aria-label={'Delete ' + t.title} onClick={() => deleteTask(t)}><Icon name="trash" /></button>}
                      </span>
                    </div>
                    {canEdit && (
                      <div className="kb-move" onClick={e => e.stopPropagation()}>
                        <button className="chev" title="Move left" disabled={i === 0} onClick={() => move(t, BOARD_COLUMNS[i - 1].id)}>‹</button>
                        <button className="chev" title="Move right" disabled={i === BOARD_COLUMNS.length - 1} onClick={() => move(t, BOARD_COLUMNS[i + 1].id)}>›</button>
                        <button className="chev kb-tick" title="Done — dump it" aria-label="Mark done" onClick={() => move(t, 'done')}>✓</button>
                      </div>
                    )}
                  </article>
                );
              })}
              {c.createTask && <button className="kb-add" onClick={() => add(col.id)}><Icon name="plus" /> Add task</button>}
            </div>
          </section>
        ))}
      </div>}

      {mode === 'board' && (
        <div className={'kb-dump' + (over === 'done' ? ' over' : '') + (dumpOpen ? ' open' : '')}
          onDragOver={e => { if (dragId.current) { e.preventDefault(); setOver('done'); } }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(o => (o === 'done' ? null : o)); }}
          onDrop={dumpDone}>
          {dumpOpen && (
            <div className="kb-dump-list" role="list" aria-label="Done tasks">
              {done.length === 0 && <div className="kb-dump-empty">Nothing dumped yet.</div>}
              {done.map(t => {
                const p = t.projectId ? projById.get(t.projectId) : null;
                return (
                  <div className="kb-dump-row" role="listitem" key={t.id}>
                    <span className="kb-dump-title" title={t.delayReason ? 'Delayed: ' + t.delayReason : undefined}>{t.title}</span>
                    <span className="kb-dump-meta">{p ? p.name : 'General'}{t.doneAt ? ' · ' + fmtWhen(t.doneAt) : t.completedAt ? ' · ' + t.completedAt : ''}{t.doneBy ? ' · by ' + t.doneBy : ''}</span>
                    {c.editTask(t) && <button className="btn-ghost kb-dump-undo" title="Put it back in To do" onClick={() => move(t, 'todo')}>↺ Reopen</button>}
                    {c.deleteTask(t) && <button className="chev kb-del" title="Delete this task" aria-label={'Delete ' + t.title} onClick={() => deleteTask(t)}><Icon name="trash" /></button>}
                  </div>
                );
              })}
            </div>
          )}
          <button className="kb-dump-bar" aria-expanded={dumpOpen} onClick={() => setDumpOpen(o => !o)}>
            <span className="kb-dump-ic"><Icon name="trash" /></span>
            <span className="kb-dump-label">Done</span>
            <span className="kb-count">{done.length}</span>
            <span className="kb-dump-hint">{over === 'done' ? 'Drop to finish it' : 'Drop finished tasks here'}</span>
            <span className="kb-dump-chev">{dumpOpen ? '▾' : '▴'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
