import { can } from '../lib/perms.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';
import { WhatsAppButton } from '../components/WhatsAppButton.jsx';
import { today, formatDueDate, asMeList } from '../lib/format.js';

const fmtDT = s => {
  if (!s) return 'No time set';
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

export function Meetings() {
  const { doc, commit, calendarAdd, me } = useLedger();
  const c = can(me);
  const edit = c.meetings === 'edit';
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const ms = doc.meetings.slice().sort((a, b) => (b.datetime || b.createdAt).localeCompare(a.datetime || a.createdAt));

  const markDone = m => {
    commit(d => { const x = d.meetings.find(q => q.id === m.id); x.done = !x.done; x.completedAt = x.done ? today() : null; });
    if (!m.done) toast('Meeting marked completed. Add any follow-ups.', 'success');
  };
  const addCal = m => {
    if (!m.datetime) { toast('Set the meeting date & time first.'); return; }
    const desc = [m.agenda, (m.attendees || []).length ? ('Attendees: ' + m.attendees.join(', ')) : '', m.summary].filter(Boolean).join('\n\n');
    calendarAdd([{ summary: 'Meeting: ' + m.title, description: desc, start: m.datetime, location: m.location || '', people: m.attendees || [] }]);
  };
  const del = async m => {
    if (!await dialog.confirm({ title: 'Delete this meeting?', message: '"' + m.title + '"', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.meetings = d.meetings.filter(x => x.id !== m.id); });
  };

  return (
    <>
      <div className="dash-section-head">
        <div className="dash-section-title">Meetings</div>
        {edit && <button className="btn-primary" onClick={() => openModal('meeting', {})}><Icon name="plus" /> Add Meeting</button>}
      </div>
      {ms.length ? (
        <div className="meeting-grid">
          {ms.map(m => {
            const tasks = doc.tasks.filter(t => m.taskIds.includes(t.id));
            return (
              <div key={m.id} className={'meeting-card ' + (m.done ? 'done' : '')}>
                <div className="meeting-head">
                  <div>
                    <div className="meeting-title">{m.title}{m.done && <> <span className="status-chip s-completed">✓ Completed{m.completedAt ? ' ' + m.completedAt : ''}</span></>}</div>
                    <div className="meeting-time"><IconDot name="calendar" size={12} /> {fmtDT(m.datetime)}{!m.done && m.datetime && <span className={'ns-item-due mt-count ' + (formatDueDate(m.datetime.slice(0, 10)) || {}).status}>{(formatDueDate(m.datetime.slice(0, 10)) || {}).text}</span>}</div>
                    {m.location && <div className="meeting-time">📍 {m.location}</div>}
                    {(m.attendees || []).length > 0 && <div className="meeting-time">👥 {asMeList(m.attendees, me).join(', ')}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {edit && <button className="btn-secondary" title="Paste transcript → AI extracts tasks" onClick={() => openModal('process', { id: m.id })}>
                      <IconDot name="spark" size={12} /> {m.processedAt ? 'Re-process' : 'Process with AI'}
                    </button>}
                    {edit && <button className="chev" title={m.done ? 'Reopen meeting' : 'Mark completed'} onClick={() => markDone(m)}><Icon name={m.done ? 'spark' : 'check'} /></button>}
                    <WhatsAppButton names={m.attendees} title="Follow up with attendees on WhatsApp" message={n => { const mine = (doc.tasks || []).filter(t => (m.taskIds || []).includes(t.id) && t.status !== 'done' && (t.assignees || []).some(a => a.toLowerCase() === n.toLowerCase())); return 'Hi ' + n + ', following up on our meeting "' + m.title + '"' + (mine.length ? '. Pending for you: ' + mine.map(t => t.title).join('; ') : '') + '. Any update?'; }} />
                    <button className="chev" title="Add to Google Calendar" onClick={() => addCal(m)}><Icon name="calendar" /></button>
                    {edit && <button className="chev" title="Edit" onClick={() => openModal('meeting', { editId: m.id })}><Icon name="pencil" /></button>}
                    {edit && <button className="chev" title="Delete" onClick={() => del(m)}><Icon name="trash" /></button>}
                  </div>
                </div>
                {m.agenda && <div className="meeting-section"><div className="detail-label">Agenda</div><div className="detail-value" style={{ whiteSpace: 'pre-wrap' }}>{m.agenda}</div></div>}
                {m.summary && <div className="meeting-section"><div className="detail-label">AI Summary</div><div className="detail-value" style={{ whiteSpace: 'pre-wrap' }}>{m.summary}</div></div>}
                {tasks.length > 0 && (
                  <div className="meeting-section">
                    <div className="detail-label">Action items ({tasks.length})</div>
                    {tasks.map(t => (
                      <div key={t.id} className={'task-mini ' + (t.status === 'done' ? 'done' : '')}>
                        {t.status === 'done' ? '✓' : '○'} {t.title}{(t.assignees || []).length > 0 && ` — ${asMeList(t.assignees, me).join(', ')}`}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ marginTop: 12 }}>
                  {c.createTask && <button className="btn-ghost" style={{ fontSize: 11, padding: '4px 10px' }}
                    onClick={() => openModal('task', { follow: { assignees: m.attendees || [], meetingId: m.id } })}><Icon name="plus" /> Follow-up task</button>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="calendar" /></div>
          <h3>No meetings yet</h3>
          <p>Add a meeting with its agenda. After it happens, paste the transcript or summary and let AI pull out the action items as tasks.</p>
          {edit && <button className="btn-primary" onClick={() => openModal('meeting', {})}><Icon name="plus" /> Add Meeting</button>}
        </div>
      )}
    </>
  );
}
