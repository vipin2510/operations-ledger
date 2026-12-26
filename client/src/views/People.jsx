import { useState } from 'react';
import { can } from '../lib/perms.js';
import { fmtWhen, today, toLocalISO } from '../lib/format.js';
import { seenOf } from '../lib/model.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';

export function People() {
  const { doc, commit, whatsappTo, me } = useLedger();
  const edit = can(me).people === 'edit';
  const { openModal } = useUI();
  const dialog = useDialog();
  const [showDone, setShowDone] = useState(null);   // person id whose finished tasks are listed
  const [range, setRange] = useState('all');         // all | today | 7 | 30  — which days of finished tasks to list
  const dayOf = t => (t.doneAt ? toLocalISO(new Date(t.doneAt)) : t.completedAt || '');
  const since = range === 'all' ? '' : range === 'today' ? today() : toLocalISO(new Date(Date.now() - (Number(range) - 1) * 864e5));
  const niceDay = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const people = [...doc.people].sort((a, b) => a.name.localeCompare(b.name));

  const del = async p => {
    if (!await dialog.confirm({ title: 'Delete this profile?', message: '"' + p.name + '" — tasks already assigned keep the name.', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.people = d.people.filter(x => x.id !== p.id); });
  };

  return (
    <>
      <div className="dash-section-head"><div className="dash-section-title">People</div>{edit && <button className="btn-primary" onClick={() => openModal('person', {})}><Icon name="plus" /> Add Person</button>}</div>
      {people.length ? (
        <div className="meeting-grid">
          {people.map(p => {
            const lc = p.name.toLowerCase();
            const mine = doc.tasks.filter(t => (t.assignees || []).some(a => a.toLowerCase() === lc));
            const openList = mine.filter(t => t.status !== 'done');
            const openTasks = openList.length;
            const unopened = openList.filter(t => !seenOf(t, p.name)).length;
            // finished by this person (the server records who); older tasks without that record count for their assignees
            const doneList = doc.tasks.filter(t => t.status === 'done' && (t.doneBy ? t.doneBy.toLowerCase() === lc : (t.assignees || []).some(a => a.toLowerCase() === lc)))
              .sort((a, b) => String(b.doneAt || b.completedAt || '').localeCompare(String(a.doneAt || a.completedAt || '')));
            const projCount = doc.projects.filter(pr => (pr.assignee || '').toLowerCase() === lc || (pr.members || []).some(m => m.toLowerCase() === lc)).length;
            return (
              <div className="meeting-card" key={p.id}>
                <div className="meeting-head">
                  <div>
                    <div className="meeting-title">{p.name}{p.role && <> <span className="firm-chip">{p.role}</span></>}</div>
                    <div className="meeting-time">
                      {p.phone ? '📱 ' + p.phone : <span style={{ color: 'var(--ink-4)' }}>No WhatsApp number</span>}{p.email && ' · ' + p.email}
                    </div>
                    {p.note && <div className="meeting-time" style={{ color: 'var(--ink-3)', whiteSpace: 'pre-wrap' }}>{p.note}</div>}
                    <div className="meeting-time">{openTasks} open task{openTasks === 1 ? '' : 's'}{unopened > 0 && <> ({unopened} not opened yet)</>} · {doneList.length} done · {projCount} project{projCount === 1 ? '' : 's'}</div>
                    {doneList.length > 0 && <button className="btn-ghost pp-done-btn" onClick={() => setShowDone(showDone === p.id ? null : p.id)}>{showDone === p.id ? 'Hide completed tasks' : 'Completed tasks (' + doneList.length + ')'}</button>}
                    {showDone === p.id && (
                      <div className="pp-done">
                        <div className="pp-range">
                          {[['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['all', 'All']].map(([v, l]) => <button key={v} className={'pp-chip' + (range === v ? ' on' : '')} onClick={() => setRange(v)}>{l}</button>)}
                        </div>
                        {(() => {
                          const shown = doneList.filter(t => !since || dayOf(t) >= since);
                          if (!shown.length) return <div className="pp-done-meta" style={{ padding: '6px 0' }}>No finished tasks in this period.</div>;
                          const days = [...new Set(shown.map(dayOf))];
                          return days.slice(0, 40).map(d => {
                            const rows = shown.filter(t => dayOf(t) === d);
                            return (
                              <div key={d || 'none'}>
                                <div className="pp-day">{d ? niceDay(d) : 'Date unknown'} · {rows.length} done</div>
                                {rows.map(t => (
                                  <div key={t.id} className="pp-done-row">
                                    <span className="pp-done-title">{t.title}</span>
                                    <span className="pp-done-meta">{t.doneAt ? fmtWhen(t.doneAt).replace(/^\d+ \w+, /, '') : ''}{t.delayReason ? ' · delayed: ' + t.delayReason : ''}</span>
                                  </div>
                                ))}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {p.phone && <button className="btn-secondary" title="Open WhatsApp" onClick={() => whatsappTo(p.name)}><IconDot name="whatsapp" size={14} color="#25D366" /> WhatsApp</button>}
                    {edit && <button className="chev" title="Edit" onClick={() => openModal('person', { editId: p.id })}><Icon name="pencil" /></button>}
                    {edit && <button className="chev" title="Delete" onClick={() => del(p)}><Icon name="trash" /></button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="user" /></div>
          <h3>No people yet</h3>
          <p>Add the people you work with once — their WhatsApp number and role — then assign tasks and projects to them and message them in one tap.</p>
          {edit && <button className="btn-primary" onClick={() => openModal('person', {})}><Icon name="plus" /> Add Person</button>}
        </div>
      )}
    </>
  );
}
