import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { can } from '../lib/perms.js';
import { daysSince, newId, today } from '../lib/format.js';
import { APPROVAL_KINDS, approvalHealth, kindLabel } from '../lib/model.js';

const fmtDay = iso => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
// "3 days late" / "today" / "in 4 days" for a follow-up date.
function dueText(iso) {
  const d = daysSince(iso);
  if (d == null) return '';
  if (d > 0) return d + (d === 1 ? ' day late' : ' days late');
  return d === 0 ? 'today' : 'in ' + (-d) + (d === -1 ? ' day' : ' days');
}

const FILTERS = [
  ['active', 'In progress'], ['attention', 'Late'], ['followup', 'Due today or late'], ['done', 'Finished'], ['all', 'All'],
];

// Open follow-ups first (nearest date first, undated last), then the ones already done.
const ordered = list => [...list].sort((x, y) => (Number(x.done) - Number(y.done)) || ((x.date || '9999') < (y.date || '9999') ? -1 : (x.date || '9999') > (y.date || '9999') ? 1 : 0));

// One line at the bottom of a card to add another follow-up to the chain.
function QuickAdd({ onAdd }) {
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const add = () => { if (!text.trim() && !date) return; onAdd(text.trim() || 'Follow up', date); setText(''); setDate(''); };
  return (
    <div className="ap-quick">
      <input className="field-input" value={text} maxLength={300} placeholder="Add another follow-up…" aria-label="New follow-up" onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} />
      <input className="field-input mono" type="date" value={date} aria-label="Follow-up date" onChange={e => setDate(e.target.value)} />
      <button className="btn-secondary" onClick={add}><Icon name="plus" /> Add</button>
    </div>
  );
}

export function Approvals() {
  const { doc, commit, me, calendarAdd } = useLedger();
  const { openModal } = useUI();
  const c = can(me);
  const [filter, setFilter] = useState('active');
  const [kind, setKind] = useState('');
  const [owner, setOwner] = useState('');

  const rows = useMemo(() => (doc.approvals || []).map(a => ({ a, h: approvalHealth(a) })), [doc.approvals]);
  const active = rows.filter(r => r.h.active);
  const stats = {
    active: active.length,
    late: active.reduce((n, r) => n + r.h.overdue.length, 0),
    today: active.reduce((n, r) => n + r.h.dueToday.length, 0),
    papers: active.reduce((n, r) => n + r.h.missing.length, 0),
  };
  // People who carry a chain or any of its follow-ups.
  const owners = [...new Set((doc.approvals || []).flatMap(a => [a.owner, ...(a.followups || []).map(f => f.owner)]).filter(Boolean))].sort();

  const shown = rows.filter(({ a, h }) => {
    if (kind && a.kind !== kind) return false;
    if (owner && a.owner !== owner && !(a.followups || []).some(f => f.owner === owner)) return false;
    if (filter === 'active') return h.active;
    if (filter === 'attention') return h.attention;
    if (filter === 'followup') return h.followOverdue || h.followToday;
    if (filter === 'done') return !h.active;
    return true;
  }).sort((x, y) => (Number(y.h.attention) - Number(x.h.attention)) || ((x.h.next ? x.h.next.date : '9999') < (y.h.next ? y.h.next.date : '9999') ? -1 : 1));

  const upChain = (id, fn) => commit(d => { const x = d.approvals.find(q => q.id === id); if (x) fn(x); });
  const setFinished = (a, fin) => upChain(a.id, x => { x.stage = fin ? 'done' : 'prep'; });
  const tick = (a, f) => upChain(a.id, x => { const y = x.followups.find(q => q.id === f.id); if (y) { y.done = !y.done; if (y.done) x.lastFollowUp = today(); } });
  const addFollowup = (a, text, date) => upChain(a.id, x => { x.followups.push({ id: newId(), text, date, owner: '', done: false }); });
  // Put one follow-up on MY Google Calendar (the person it is with gets theirs automatically when the date is set).
  const addToCalendar = (a, f) => calendarAdd([{
    summary: 'Follow-up: ' + f.text + ' — ' + a.title, allDay: true, date: f.date, people: me && me.name ? [me.name] : [],
    description: [a.title, a.authority ? 'Office: ' + a.authority : '', a.refNo ? 'Ref: ' + a.refNo : ''].filter(Boolean).join('\n'),
  }], 'me');
  const projectName = id => { const p = doc.projects.find(x => x.id === id); return p ? p.name : ''; };

  return (
    <div className="ap-page">
      <div className="dash-section-head">
        <div>
          <div className="dash-section-title">Follow-ups</div>
          <div className="ap-sub">GeM, STQC, copyright… — one chain per office; every follow-up in it has its own date and person.</div>
        </div>
        {c.manageApprovals && <button className="btn-primary" onClick={() => openModal('approval', {})}><Icon name="plus" /> New follow-up chain</button>}
      </div>

      <div className="ap-stats">
        <button className={'ap-stat' + (filter === 'active' ? ' on' : '')} onClick={() => setFilter('active')}><b>{stats.active}</b><span>Chains in progress</span></button>
        <button className={'ap-stat' + (stats.late ? ' bad' : '') + (filter === 'attention' ? ' on' : '')} onClick={() => setFilter('attention')}><b>{stats.late}</b><span>Late follow-ups</span></button>
        <button className={'ap-stat' + (stats.today ? ' warn' : '') + (filter === 'followup' ? ' on' : '')} onClick={() => setFilter('followup')}><b>{stats.today}</b><span>Due today</span></button>
        <div className="ap-stat static"><b>{stats.papers}</b><span>Documents still needed</span></div>
      </div>

      <div className="ap-filters">
        <div className="pp-range">
          {FILTERS.map(([k, label]) => <button key={k} className={'pp-chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        <div className="ap-selects">
          <Select className="field-select" aria-label="Office" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">All offices</option>
            {APPROVAL_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
          </Select>
          {owners.length > 1 && (
            <Select className="field-select" aria-label="Responsible" value={owner} onChange={e => setOwner(e.target.value)}>
              <option value="">Everyone</option>
              {owners.map(o => <option key={o} value={o}>{o}</option>)}
            </Select>
          )}
        </div>
      </div>

      {shown.length ? (
        <div className="ap-list">
          {shown.map(({ a, h }) => {
            const canEdit = c.editApproval(a);
            const gotPapers = h.paperTotal - h.missing.length;
            const fus = ordered(a.followups || []);
            const doneN = fus.filter(f => f.done).length;
            return (
              <div key={a.id} className={'ap-card' + (h.attention ? ' warn' : '') + (!h.active ? ' off' : '')}>
                <div className="ap-head">
                  <div className="ap-titlebox">
                    <button className="ap-title" onClick={() => openModal('approval', { editId: a.id })}>{a.title}</button>
                    <div className="ap-chips">
                      <span className="ap-chip kind">{kindLabel(a)}</span>
                      {!h.active && <span className="ap-chip plain">{a.stage === 'dropped' ? 'Dropped' : 'Finished'}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <div className="ap-actions">
                      <button className="btn-ghost" onClick={() => setFinished(a, h.active)} title={h.active ? 'Nothing more to chase — close it' : 'Start chasing it again'}>{h.active ? 'Finished' : 'Reopen'}</button>
                      <button className="btn-secondary" onClick={() => openModal('approval', { editId: a.id, focus: 'log' })} title="Note what you followed up on"><Icon name="chat" /> Log</button>
                      <button className="chev" title="Open" onClick={() => openModal('approval', { editId: a.id })}><Icon name="pencil" /></button>
                    </div>
                  )}
                </div>

                <div className="ap-meta">
                  {a.owner && <span><Icon name="user" /> <b>{a.owner}</b></span>}
                  {a.authority && <span>🏛 {a.authority}</span>}
                  {a.refNo && <span>Ref {a.refNo}</span>}
                  {a.projectId && projectName(a.projectId) && <span>📁 {projectName(a.projectId)}</span>}
                </div>

                <div className="ap-fus">
                  {fus.length === 0 && <div className="ap-fu none"><Icon name="warn" /> No follow-up yet{a.lastFollowUp ? ' · last followed up ' + fmtDay(a.lastFollowUp) : ''}</div>}
                  {fus.map(f => {
                    const late = !f.done && f.date && daysSince(f.date) > 0, tod = !f.done && f.date && daysSince(f.date) === 0;
                    const who = f.owner || a.owner;
                    return (
                      <div key={f.id} className={'ap-fu' + (f.done ? ' done' : late ? ' late' : tod ? ' today' : '')}>
                        <input type="checkbox" checked={f.done} disabled={!canEdit} aria-label={'Done: ' + f.text} onChange={() => tick(a, f)} />
                        <span className="ap-fu-date">{f.date ? fmtDay(f.date) : 'no date'}</span>
                        <span className="ap-fu-text">{f.text}</span>
                        {!f.done && f.date && <span className="ap-fu-due">{dueText(f.date)}</span>}
                        {who && <span className="ap-fu-who">{who}</span>}
                        {!f.done && f.date && <button className="chev" title="Add this follow-up to my Google Calendar" onClick={() => addToCalendar(a, f)}><Icon name="calendar" /></button>}
                      </div>
                    );
                  })}
                  {doneN > 0 && fus.length > doneN && <div className="ap-fu-note">{doneN} of {fus.length} done</div>}
                </div>

                {h.allDone && <div className="ap-next ok"><Icon name="check" /> Every follow-up is done{canEdit ? ' — press Finished if there is nothing more to chase.' : '.'}</div>}

                {h.paperTotal > 0 && (
                  <div className="ap-papers">
                    <div className="ap-bar"><i style={{ width: Math.round(100 * gotPapers / h.paperTotal) + '%' }} /></div>
                    <div className="ap-papers-txt"><b>{gotPapers}/{h.paperTotal}</b> documents ready{h.missing.length > 0 && <> · <span className="ap-miss">needed: {h.missing.slice(0, 3).map(p => p.name).join('; ')}{h.missing.length > 3 ? ' +' + (h.missing.length - 3) + ' more' : ''}</span></>}</div>
                  </div>
                )}

                {canEdit && h.active && <QuickAdd onAdd={(text, date) => addFollowup(a, text, date)} />}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="check" /></div>
          <h3>{(doc.approvals || []).length ? 'Nothing here for this filter' : (c.manageApprovals ? 'No follow-up chains yet' : 'Nothing is assigned to you here')}</h3>
          <p>{(doc.approvals || []).length ? 'Try another filter above.' : (c.manageApprovals
            ? 'Pick an office — GeM, STQC, copyright — and you get its list of documents. Then add as many follow-ups as you need, each with its own date and person. Start with one:'
            : 'When a manager gives you a follow-up to chase, it shows up here.')}</p>
          {c.manageApprovals && !(doc.approvals || []).length && (
            <div className="ap-starts">
              {APPROVAL_KINDS.filter(k => k.id !== 'other').map(k => <button key={k.id} className="btn-secondary" onClick={() => openModal('approval', { kind: k.id })}><Icon name="plus" /> {k.label}</button>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
