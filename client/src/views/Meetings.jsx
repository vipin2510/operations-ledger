import { useMemo, useState } from 'react';
import { can } from '../lib/perms.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';
import { WhatsAppButton } from '../components/WhatsAppButton.jsx';
import { api } from '../lib/api.js';
import { today, newId, formatDueDate, asMeList } from '../lib/format.js';
import { Who, More } from '../components/Who.jsx';
import { normalizeTask, nextTaskOrder, markDone as markTaskDone, addMissingPeople, allPeople } from '../lib/model.js';

const fmtDT = s => {
  if (!s) return 'No time set';
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};
const lc = s => String(s || '').trim().toLowerCase();
const WORDS = {
  meet: { tab: 'Meetings', one: 'meeting', Add: 'Add Meeting', badge: 'Meet', emptyH: 'No meetings yet', emptyP: 'Add a meeting with its agenda. After it happens, paste the transcript or summary and let AI pull out the action items as tasks.' },
  visit: { tab: 'Visits', one: 'visit', Add: 'Add Visit', badge: 'Visit', emptyH: 'No visits yet', emptyP: 'Note a place you are going to — now, later or one already done — and the people you meet there. Group visits that belong together, and keep their follow-ups in one place.' },
};

// One meeting or visit.
function Card({ m, edit }) {
  const { doc, commit, calendarAdd, me } = useLedger();
  const { openModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const c = can(me);
  const visit = m.kind === 'visit';
  const W = WORDS[visit ? 'visit' : 'meet'];
  const tasks = doc.tasks.filter(t => (m.taskIds || []).includes(t.id));

  const markDone = () => {
    commit(d => { const x = d.meetings.find(q => q.id === m.id); x.done = !x.done; x.completedAt = x.done ? today() : null; });
    if (!m.done) toast(visit ? 'Marked as visited.' : 'Meeting marked completed. Add any follow-ups.', 'success');
  };
  const addCal = () => {
    if (!m.datetime) { toast('Set the ' + W.one + ' date & time first.'); return; }
    const desc = [m.agenda, (m.attendees || []).length ? ((visit ? 'People to meet: ' : 'Attendees: ') + m.attendees.join(', ')) : '', m.summary].filter(Boolean).join('\n\n');
    calendarAdd([{ summary: (visit ? 'Visit: ' : 'Meeting: ') + m.title, description: desc, start: m.datetime, location: m.location || '', people: m.attendees || [] }]);
  };
  const del = async () => {
    if (!await dialog.confirm({ title: 'Delete this ' + W.one + '?', message: '"' + m.title + '"', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.meetings = d.meetings.filter(x => x.id !== m.id); });
  };
  const wa = n => {
    if (visit) return 'Hi ' + n + ', I will be in ' + m.title + (m.datetime ? ' on ' + fmtDT(m.datetime) : '') + '. Can we meet?';
    const mine = (doc.tasks || []).filter(t => (m.taskIds || []).includes(t.id) && t.status !== 'done' && (t.assignees || []).some(a => lc(a) === lc(n)));
    return 'Hi ' + n + ', following up on our meeting "' + m.title + '"' + (mine.length ? '. Pending for you: ' + mine.map(t => t.title).join('; ') : '') + '.';
  };
  const cd0 = !m.done && m.datetime ? formatDueDate(m.datetime.slice(0, 10)) : null;
  const cd = cd0 && visit && cd0.diff < 0 ? null : cd0;      // a visit already gone by is history, not "overdue"

  return (
    <div className={'meeting-card ' + (m.done ? 'done' : '')}>
      <div className="meeting-head">
        <div>
          <div className="meeting-title"><span className={'mk-badge ' + (visit ? 'visit' : 'meet')}>{W.badge}</span>{m.title}{m.done && <> <span className="status-chip s-completed">✓ {visit ? 'Visited' : 'Completed'}{m.completedAt ? ' ' + m.completedAt : ''}</span></>}</div>
          <div className="meeting-time"><IconDot name="calendar" size={12} /> {fmtDT(m.datetime)}{cd && <span className={'ns-item-due mt-count ' + cd.status}>{cd.text}</span>}</div>
          {m.location && <div className="meeting-time">📍 {m.location}</div>}
          {(m.attendees || []).length > 0 && <div className="meeting-time">👥 {visit ? 'Meeting: ' : ''}{asMeList(m.attendees, me).join(', ')}</div>}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {edit && !visit && <button className="btn-secondary" title="Paste transcript → AI extracts tasks" onClick={() => openModal('process', { id: m.id })}>
            <IconDot name="spark" size={12} /> {m.processedAt ? 'Re-process' : 'Process with AI'}
          </button>}
          {edit && <button className="chev" title={m.done ? 'Reopen' : (visit ? 'Mark visited' : 'Mark completed')} onClick={markDone}><Icon name={m.done ? 'spark' : 'check'} /></button>}
          <WhatsAppButton names={m.attendees} title={visit ? 'Tell them on WhatsApp you are coming' : 'Follow up with attendees on WhatsApp'} message={wa} />
          <button className="chev" title="Add to Google Calendar" onClick={addCal}><Icon name="calendar" /></button>
          {edit && <button className="chev" title="Edit" onClick={() => openModal('meeting', { editId: m.id })}><Icon name="pencil" /></button>}
          {edit && <button className="chev" title="Delete" onClick={del}><Icon name="trash" /></button>}
        </div>
      </div>
      {m.agenda && <div className="meeting-section"><div className="detail-label">{visit ? 'Purpose / notes' : 'Agenda'}</div><div className="detail-value" style={{ whiteSpace: 'pre-wrap' }}>{m.agenda}</div></div>}
      {m.summary && <div className="meeting-section"><div className="detail-label">AI Summary</div><div className="detail-value" style={{ whiteSpace: 'pre-wrap' }}>{m.summary}</div></div>}
      {tasks.length > 0 && (
        <div className="meeting-section">
          <div className="detail-label">Action items ({tasks.length})</div>
          {tasks.map(t => (
            <div key={t.id} className={'task-mini ' + (t.status === 'done' ? 'done' : '')}>
              {t.status === 'done' ? '✓' : '○'} {t.title}{(t.assignees || []).length > 0 && <> — <Who names={t.assignees} me={me} /></>}
            </div>
          ))}
        </div>
      )}
      {!m.group && (edit || c.createTask) && <div className="mg-actions">
        {edit && <button className="btn-secondary" title={'Start a chain: the next ' + W.one + ' is added together with this one'}
          onClick={() => openModal('meeting', { kind: visit ? 'visit' : 'meet', group: m.title, chainFrom: m.id })}><Icon name="plus" /> Next {W.one} in this chain</button>}
        {c.createTask && <button className="btn-secondary"
          onClick={() => openModal('task', { follow: { assignees: m.attendees || [], meetingId: m.id } })}><Icon name="plus" /> Follow-up task</button>}
      </div>}
    </div>
  );
}

// The follow-up todos of one group of meetings / visits: tick them off, add one by hand, or describe what happened and let the AI make them.
function GroupTasks({ group, kind }) {
  const { doc, commit, me, team, notifyTask } = useLedger();
  const toast = useToast();
  const c = can(me);
  const W = WORDS[kind];
  const [mode, setMode] = useState('');            // '' | 'manual' | 'ai'
  const [f, setF] = useState({ title: '', who: '', due: '' });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const tasks = doc.tasks.filter(t => t.mkind === kind && lc(t.mgroup) === lc(group.name))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.due || '9999').localeCompare(b.due || '9999'));
  const open = tasks.filter(t => t.status !== 'done').length;
  const tick = id => commit(d => { const t = d.tasks.find(x => x.id === id); if (t) { if (t.status === 'done') { t.status = 'open'; t.column = 'todo'; t.completedAt = null; } else markTaskDone(t, me); } });
  const base = (title, who, due, i = 0) => normalizeTask({
    id: newId(), title, assignees: who.length ? who : (me && me.name ? [me.name] : []), due, source: 'meeting', mkind: kind, mgroup: group.name,
    createdByName: me && me.name, order: nextTaskOrder(doc.tasks) + i, createdAt: today(),
  }, doc.pipelines);

  const addManual = () => {
    const title = f.title.trim();
    if (!title) { toast('Write the follow-up first.'); return; }
    const t = base(title, f.who.trim() ? [f.who.trim()] : [], f.due);
    commit(d => { d.tasks.push(t); addMissingPeople(d, t.assignees, team); });
    if (t.assignees.some(a => lc(a) !== lc(me && me.name))) notifyTask(t);
    setF({ title: '', who: '', due: '' });
    toast('Follow-up added.', 'success');
  };
  const addAI = async () => {
    const said = text.trim();
    if (!said) { toast('Tell me what happened or what is to be done first.'); return; }
    setBusy(true);
    const r = await api('/api/meeting', { method: 'POST', body: { title: group.name, agenda: '', transcript: said, context: { today: today(), people: allPeople(doc) } } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'The AI could not make todos from that.', 'error', 7000); return; }
    const made = (Array.isArray(r.data.tasks) ? r.data.tasks : []).map((tk, i) => base(tk && tk.title, tk && tk.assignee ? [tk.assignee] : [], (tk && tk.due) || '', i)).filter(Boolean);
    if (!made.length) { toast('No todos came out of that — add a bit more detail.'); return; }
    commit(d => { d.tasks.push(...made); made.forEach(t => addMissingPeople(d, t.assignees, team)); });
    made.filter(t => t.assignees.some(a => lc(a) !== lc(me && me.name))).forEach(notifyTask);
    setText(''); setMode('');
    toast(made.length + ' todo' + (made.length === 1 ? '' : 's') + ' created for “' + group.name + '”.', 'success', 6000);
  };

  return (
    <div className="mg-fu">
      <div className="mg-fu-head">
        <b>Follow-up todos</b> {tasks.length > 0 && <span className="mg-chip">{open} open{tasks.length - open ? ' · ' + (tasks.length - open) + ' done' : ''}</span>}
        {c.createTask && <span className="mg-fu-btns">
          <button className="btn-ghost" onClick={() => setMode(mode === 'manual' ? '' : 'manual')}><Icon name="plus" /> Add</button>
          <button className="btn-secondary" onClick={() => setMode(mode === 'ai' ? '' : 'ai')}><IconDot name="spark" size={12} /> AI todos</button>
        </span>}
      </div>
      {mode === 'manual' && (
        <div className="mg-form" onKeyDown={e => { if (e.key === 'Enter') addManual(); }}>
          <input className="field-input" autoFocus value={f.title} maxLength={300} placeholder="What has to be done" onChange={e => setF(p => ({ ...p, title: e.target.value }))} />
          <input className="field-input" list="teamList" value={f.who} maxLength={120} placeholder="Who (blank = you)" onChange={e => setF(p => ({ ...p, who: e.target.value }))} />
          <input className="field-input mono" type="date" aria-label="Due date" value={f.due} onChange={e => setF(p => ({ ...p, due: e.target.value }))} />
          <button className="btn-primary" onClick={addManual}>Add</button>
        </div>
      )}
      {mode === 'ai' && (
        <div className="mg-form ai">
          <textarea className="field-textarea" autoFocus value={text} maxLength={8000} placeholder={'Type or paste what happened — e.g. “DFO sahab ne kaha 3 din me demo bhejo, Ravi quotation banayega, Kiran ko site photos lene hain”'} onChange={e => setText(e.target.value)} />
          <button className="btn-primary" disabled={busy} onClick={addAI}><IconDot name="spark" size={12} /> {busy ? 'Making todos…' : 'Create todos'}</button>
        </div>
      )}
      {tasks.length === 0 && mode === '' && <div className="mg-none">No follow-ups yet for this {W.one} group.</div>}
      {tasks.map(t => {
        const d = t.due ? formatDueDate(t.due) : null;
        return (
          <div key={t.id} className={'mg-task' + (t.status === 'done' ? ' done' : '')}>
            <button className={'task-check' + (t.status === 'done' ? ' on' : '')} aria-label={(t.status === 'done' ? 'Reopen ' : 'Done: ') + t.title} onClick={() => tick(t.id)} />
            <span className={'mk-badge ' + kind}>{W.badge}</span>
            <span className="mg-task-t">{t.title}</span>
            {(() => { const pr = t.projectId && doc.projects.find(x => x.id === t.projectId); return <span className={'pj-tag' + (pr ? '' : ' gen')}>{pr ? pr.name : 'General'}</span>; })()}
            <span className="mg-task-w"><Who names={t.assignees} me={me} /></span>
            {d && t.status !== 'done' && <span className={'ns-item-due ' + d.status} title={d.full}>{d.text}</span>}
          </div>
        );
      })}
    </div>
  );
}

// A named group of meetings (or visits): several of them stack as cards; the follow-up todos sit under them.
function Group({ group, kind, edit }) {
  const { openModal } = useUI();
  const [openAll, setOpenAll] = useState(false);
  const many = group.items.length > 1;
  return (
    <section className="mg-block">
      <div className="mg-head">
        <span className="mg-name">{group.name}</span>
        <span className="mg-chip">{group.items.length} {WORDS[kind].one}{many ? 's' : ''}</span>
        {many && <button className="btn-ghost mg-toggle" onClick={() => setOpenAll(v => !v)}>{openAll ? 'Stack them' : 'Show all ' + group.items.length}</button>}
        {edit && <button className="btn-secondary mg-add" onClick={() => openModal('meeting', { kind, group: group.name })}><Icon name="plus" /> Add {WORDS[kind].one} to this chain</button>}
      </div>
      {many && !openAll ? (
        <div className="mg-stack" onClick={e => { if (!e.target.closest('button, a, input')) setOpenAll(true); }} title="Show all">
          <div className="mg-layer l2" /><div className="mg-layer l1" />
          <Card m={group.items[0]} edit={edit} />
          <div className="mg-more">+ {group.items.length - 1} more {WORDS[kind].one}{group.items.length - 1 === 1 ? '' : 's'} in this group — click to open</div>
        </div>
      ) : (
        <div className="mg-open">{group.items.map(m => <Card key={m.id} m={m} edit={edit} />)}</div>
      )}
      <GroupTasks group={group} kind={kind} />
    </section>
  );
}

export function Meetings() {
  const { doc, me } = useLedger();
  const c = can(me);
  const edit = c.meetings === 'edit';
  const { openModal } = useUI();
  const [tab, setTab] = useState('meet');
  const [order, setOrder] = useState('nearest');      // nearest: what is coming up soonest first, then the past, newest first | latest: newest date first
  const W = WORDS[tab];
  const sortKey = m => m.datetime || m.createdAt || '';

  const entries = useMemo(() => {
    const items = doc.meetings.filter(m => (m.kind || 'meet') === tab).sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    const groups = new Map(); const out = [];
    for (const m of items) {
      const g = (m.group || '').trim();
      if (!g) { out.push({ key: m.id, at: sortKey(m), m }); continue; }
      const k = lc(g);
      if (!groups.has(k)) { const e = { key: 'g:' + k, at: sortKey(m), group: { name: g, items: [] } }; groups.set(k, e); out.push(e); }
      groups.get(k).group.items.push(m);
    }
    if (order === 'latest') return out.sort((a, b) => b.at.localeCompare(a.at));
    const day = new Date().toISOString().slice(0, 10);
    const next = e => { const keys = (e.group ? e.group.items : [e.m]).map(sortKey).filter(k => k.slice(0, 10) >= day).sort(); return keys[0] || ''; };
    const up = out.map(e => ({ e, n: next(e) })).filter(x => x.n).sort((a, b) => a.n.localeCompare(b.n)).map(x => x.e);
    const past = out.filter(e => !next(e)).sort((a, b) => b.at.localeCompare(a.at));
    return [...up, ...past];
  }, [doc.meetings, tab, order]);
  const counts = { meet: doc.meetings.filter(m => (m.kind || 'meet') === 'meet').length, visit: doc.meetings.filter(m => m.kind === 'visit').length };

  return (
    <>
      <div className="dash-section-head">
        <div className="dash-section-title">Meetings &amp; Visits</div>
        {edit && <button className="btn-primary" onClick={() => openModal('meeting', { kind: tab })}><Icon name="plus" /> {W.Add}</button>}
      </div>
      <div className="tm-tabs" role="tablist">
        {['meet', 'visit'].map(k => <button key={k} role="tab" aria-selected={tab === k} className={'tm-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{WORDS[k].tab} <span className="mg-chip">{counts[k]}</span></button>)}
      </div>
      {counts[tab] > 1 && (
        <div className="mt-sort" role="group" aria-label="Sort">
          <span className="mt-sort-l">Sort</span>
          {[['nearest', 'Nearest'], ['latest', 'Latest']].map(([k, l]) => <button key={k} className={'mt-chip' + (order === k ? ' on' : '')} aria-pressed={order === k} onClick={() => setOrder(k)}>{l}</button>)}
        </div>
      )}
      {entries.length ? (
        <div className="meeting-grid">
          {entries.map(e => e.group
            ? <Group key={e.key} group={e.group} kind={tab} edit={edit} />
            : <Card key={e.key} m={e.m} edit={edit} />)}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="calendar" /></div>
          <h3>{W.emptyH}</h3>
          <p>{W.emptyP}</p>
          {edit && <button className="btn-primary" onClick={() => openModal('meeting', { kind: tab })}><Icon name="plus" /> {W.Add}</button>}
        </div>
      )}
    </>
  );
}
