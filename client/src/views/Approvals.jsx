import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { can } from '../lib/perms.js';
import { daysSince } from '../lib/format.js';
import { APPROVAL_KINDS, APPROVAL_STAGES, approvalHealth, kindLabel, stageLabel } from '../lib/model.js';

// The steps shown as a small progress line. "Query raised" sits on the review step (the file is with the department, but stuck on an answer).
const STEPS = ['prep', 'submitted', 'review', 'done'];
const stepIndex = stage => (stage === 'query' ? 2 : Math.max(0, STEPS.indexOf(stage)));
const fmtDay = iso => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
// "3 days late" / "today" / "in 4 days" for a follow-up date.
function dueText(iso) {
  const d = daysSince(iso);
  if (d == null) return '';
  if (d > 0) return d + (d === 1 ? ' day late' : ' days late');
  return d === 0 ? 'today' : 'in ' + (-d) + (d === -1 ? ' day' : ' days');
}

const FILTERS = [
  ['active', 'In progress'], ['attention', 'Needs attention'], ['followup', 'Follow-up due'], ['done', 'Finished'], ['all', 'All'],
];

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
    stuck: active.filter(r => r.h.openBlockers.length).length,
    due: active.filter(r => r.h.followOverdue || r.h.followToday).length,
    papers: active.reduce((n, r) => n + r.h.missing.length, 0),
  };
  const owners = [...new Set((doc.approvals || []).map(a => a.owner).filter(Boolean))].sort();

  const shown = rows.filter(({ a, h }) => {
    if (kind && a.kind !== kind) return false;
    if (owner && a.owner !== owner) return false;
    if (filter === 'active') return h.active;
    if (filter === 'attention') return h.attention;
    if (filter === 'followup') return h.followOverdue || h.followToday;
    if (filter === 'done') return !h.active;
    return true;
  }).sort((x, y) => (Number(y.h.attention) - Number(x.h.attention)) || ((x.a.nextDate || '9999') < (y.a.nextDate || '9999') ? -1 : 1));

  const setStage = (a, stage) => commit(d => { const x = d.approvals.find(q => q.id === a.id); if (x) x.stage = stage; });
  // Put the next follow-up on MY Google Calendar (the owner and helpers get theirs automatically when it is set).
  const addToCalendar = a => calendarAdd([{
    summary: 'Follow-up: ' + a.title, allDay: true, date: a.nextDate, people: me && me.name ? [me.name] : [],
    description: [a.nextAction ? 'Next: ' + a.nextAction : '', a.owner ? 'Responsible: ' + a.owner : '', a.authority ? 'Office: ' + a.authority : '', a.refNo ? 'Ref: ' + a.refNo : ''].filter(Boolean).join('\n'),
  }], 'me');
  const projectName = id => { const p = doc.projects.find(x => x.id === id); return p ? p.name : ''; };

  return (
    <div className="ap-page">
      <div className="dash-section-head">
        <div>
          <div className="dash-section-title">Approvals &amp; certificates</div>
          <div className="ap-sub">GeM verification, STQC, copyright… — who has it, what is stuck, which papers are missing.</div>
        </div>
        {c.manageApprovals && <button className="btn-primary" onClick={() => openModal('approval', {})}><Icon name="plus" /> New follow-up</button>}
      </div>

      <div className="ap-stats">
        <button className={'ap-stat' + (filter === 'active' ? ' on' : '')} onClick={() => setFilter('active')}><b>{stats.active}</b><span>In progress</span></button>
        <button className={'ap-stat' + (stats.stuck ? ' bad' : '') + (filter === 'attention' ? ' on' : '')} onClick={() => setFilter('attention')}><b>{stats.stuck}</b><span>Stuck on something</span></button>
        <button className={'ap-stat' + (stats.due ? ' warn' : '') + (filter === 'followup' ? ' on' : '')} onClick={() => setFilter('followup')}><b>{stats.due}</b><span>Follow-up due</span></button>
        <div className="ap-stat static"><b>{stats.papers}</b><span>Papers still needed</span></div>
      </div>

      <div className="ap-filters">
        <div className="pp-range">
          {FILTERS.map(([k, label]) => <button key={k} className={'pp-chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        <div className="ap-selects">
          <Select className="field-select" aria-label="Type" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">All types</option>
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
            const step = stepIndex(a.stage);
            const done = a.stage === 'done', dropped = a.stage === 'dropped';
            const gotPapers = h.paperTotal - h.missing.length;
            return (
              <div key={a.id} className={'ap-card' + (h.attention ? ' warn' : '') + (!h.active ? ' off' : '')}>
                <div className="ap-head">
                  <div className="ap-titlebox">
                    <button className="ap-title" onClick={() => openModal('approval', { editId: a.id })}>{a.title}</button>
                    <div className="ap-chips">
                      <span className="ap-chip kind">{kindLabel(a)}</span>
                      <span className={'ap-chip st-' + a.stage}>{stageLabel(a.stage)}</span>
                      {h.stageDays != null && h.active && <span className="ap-chip plain" title="Days in this stage">{h.stageDays === 0 ? 'moved today' : h.stageDays + 'd in this stage'}</span>}
                    </div>
                  </div>
                  {(canEdit || (h.active && a.nextDate)) && (
                    <div className="ap-actions" onClick={e => e.stopPropagation()}>
                      {h.active && a.nextDate && <button className="chev" title="Add the next follow-up to my Google Calendar" onClick={() => addToCalendar(a)}><Icon name="calendar" /></button>}
                      {canEdit && <Select className="field-select ap-stage-select" aria-label="Move to stage" value={a.stage} onChange={e => setStage(a, e.target.value)}>
                        {APPROVAL_STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </Select>}
                      {canEdit && <button className="btn-secondary" onClick={() => openModal('approval', { editId: a.id, focus: 'log' })} title="Note what you followed up on"><Icon name="chat" /> Log follow-up</button>}
                      {canEdit && <button className="chev" title="Open" onClick={() => openModal('approval', { editId: a.id })}><Icon name="pencil" /></button>}
                    </div>
                  )}
                </div>

                <div className="ap-meta">
                  <span><Icon name="user" /> {a.owner ? <b>{a.owner}</b> : <i className="ap-none">nobody assigned yet</i>}{(a.helpers || []).length > 0 && <> + {a.helpers.join(', ')}</>}</span>
                  {a.authority && <span>🏛 {a.authority}</span>}
                  {a.refNo && <span>Ref {a.refNo}</span>}
                  {a.projectId && projectName(a.projectId) && <span>📁 {projectName(a.projectId)}</span>}
                  {a.target && <span className={h.targetLate ? 'late' : ''}>🎯 Target {fmtDay(a.target)}</span>}
                </div>

                {!dropped && (
                  <div className="ap-steps" aria-label={'Stage: ' + stageLabel(a.stage)}>
                    {STEPS.map((s, i) => <div key={s} className={'ap-step' + (i < step || done ? ' done' : '') + (i === step && !done ? ' now' : '') + (i === step && a.stage === 'query' ? ' query' : '')}><i /><span>{stageLabel(s)}</span></div>)}
                  </div>
                )}

                {h.openBlockers.length > 0 && (
                  <div className="ap-block">
                    {h.openBlockers.map(b => (
                      <div key={b.id} className="ap-block-row">
                        <span className="ap-block-ic">⛔</span>
                        <span><b>{b.text}</b>{b.with && <> — stuck with <b>{b.with}</b></>}{b.owner && <> · to clear: <b>{b.owner}</b></>}{b.since && <> · {daysSince(b.since) > 0 ? daysSince(b.since) + 'd' : 'since today'}</>}</span>
                      </div>
                    ))}
                  </div>
                )}

                {h.paperTotal > 0 && (
                  <div className="ap-papers">
                    <div className="ap-bar"><i style={{ width: Math.round(100 * gotPapers / h.paperTotal) + '%' }} /></div>
                    <div className="ap-papers-txt"><b>{gotPapers}/{h.paperTotal}</b> papers ready{h.missing.length > 0 && <> · <span className="ap-miss">needed: {h.missing.slice(0, 3).map(p => p.name + (p.who ? ' (' + p.who + ')' : '')).join('; ')}{h.missing.length > 3 ? ' +' + (h.missing.length - 3) + ' more' : ''}</span></>}</div>
                  </div>
                )}

                {h.active && (
                  <div className={'ap-next' + (h.followOverdue ? ' late' : h.followToday ? ' today' : '')}>
                    {a.nextDate
                      ? <><Icon name="calendar" /> Next follow-up <b>{fmtDay(a.nextDate)}</b> ({dueText(a.nextDate)}){a.nextAction && <> — {a.nextAction}</>}</>
                      : <><Icon name="warn" /> No follow-up date set{a.lastFollowUp ? ' · last followed up ' + fmtDay(a.lastFollowUp) : ''}</>}
                  </div>
                )}
                {done && a.doneAt && <div className="ap-next ok"><Icon name="check" /> Granted {fmtDay(a.doneAt.slice(0, 10))}</div>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="check" /></div>
          <h3>{(doc.approvals || []).length ? 'Nothing here for this filter' : (c.manageApprovals ? 'No follow-ups yet' : 'Nothing is assigned to you here')}</h3>
          <p>{(doc.approvals || []).length ? 'Try another filter above.' : (c.manageApprovals
            ? 'Track a GeM verification, an STQC certificate or a copyright filing: who is responsible, which papers are missing and what is stuck. Start with one:'
            : 'When a manager gives you a certificate or approval to chase, it shows up here.')}</p>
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
