import { useEffect, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Modal, ModalHead } from '../components/Modal.jsx';
import { Select } from '../components/Select.jsx';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { Icon } from '../components/Icon.jsx';
import { can } from '../lib/perms.js';
import { api } from '../lib/api.js';
import { newId, today } from '../lib/format.js';
import { fmtWhen } from '../lib/format.js';
import { APPROVAL_KINDS, APPROVAL_STAGES, PAPER_STATES, PAPER_TEMPLATES, normalizeApproval, allPeople, stageLabel } from '../lib/model.js';

const paperRow = name => ({ id: newId(), name, state: 'needed', who: '', due: '', note: '' });
// Papers that are still just the untouched starter list for a type (so changing the type can swap the list).
const isStarter = (papers, kind) => papers.every(p => p.state === 'needed' && !p.who && !p.due && (PAPER_TEMPLATES[kind] || []).includes(p.name));

export function ApprovalModal({ editId, kind: presetKind, focus }) {
  const { doc, commit, me } = useLedger();
  const { closeModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const c = can(me);
  const a = editId ? doc.approvals.find(x => x.id === editId) : null;
  const canEdit = a ? c.editApproval(a) : c.manageApprovals;
  const manage = c.manageApprovals;
  const logRef = useRef(null);
  const titleRef = useRef(null);
  const startKind = a?.kind || presetKind || 'gem';

  const [f, setF] = useState({
    title: a?.title || '', kind: startKind, kindLabel: a?.kindLabel || '', authority: a?.authority || '', refNo: a?.refNo || '',
    projectId: a?.projectId || '', owner: a?.owner || '', helpers: a?.helpers || [], stage: a?.stage || 'prep',
    target: a?.target || '', nextDate: a?.nextDate || '', nextAction: a?.nextAction || '',
  });
  const [papers, setPapers] = useState(() => (a ? a.papers : (PAPER_TEMPLATES[startKind] || []).map(paperRow)));
  const [blockers, setBlockers] = useState(a?.blockers || []);
  const [note, setNote] = useState('');
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    const t = setTimeout(() => (focus === 'log' ? logRef : titleRef).current?.focus(), 60);
    return () => clearTimeout(t);
  }, [focus]);

  const changeKind = k => {
    setF(p => ({ ...p, kind: k }));
    if (!a && isStarter(papers, f.kind)) setPapers((PAPER_TEMPLATES[k] || []).map(paperRow));      // a new entry: swap the starter checklist
  };
  const addStarter = () => {
    const have = new Set(papers.map(p => p.name.toLowerCase()));
    const add = (PAPER_TEMPLATES[f.kind] || []).filter(n => !have.has(n.toLowerCase())).map(paperRow);
    if (!add.length) { toast('The starter list is already there.'); return; }
    setPapers(p => [...p, ...add]);
  };
  const upPaper = (id, patch) => setPapers(l => l.map(p => (p.id === id ? { ...p, ...patch } : p)));
  const upBlock = (id, patch) => setBlockers(l => l.map(b => (b.id === id ? { ...b, ...patch } : b)));

  const save = () => {
    const title = f.title.trim();
    if (!title) { toast('Give it a name first, e.g. “GeM verification — Ledgeop”.'); titleRef.current?.focus(); return; }
    const data = {
      ...f, title, helpers: f.helpers.filter(h => h.toLowerCase() !== f.owner.trim().toLowerCase()),
      papers: papers.filter(p => p.name.trim()), blockers: blockers.filter(b => b.text.trim()),
    };
    const text = note.trim();
    const comments = [...(a?.comments || []), ...(text ? [{ id: newId(), text }] : [])];
    if (text) data.lastFollowUp = today();       // writing what you followed up on counts as a follow-up today
    if (a) commit(d => { const x = d.approvals.find(q => q.id === a.id); if (x) { Object.assign(x, data); x.comments = comments; } });
    else {
      const n = normalizeApproval({ id: newId(), ...data, comments, createdBy: me && me.email, createdAt: today() });
      commit(d => { d.approvals.push(n); });
    }
    // Tell the person (via the optional webhook, and — on the server — their Google Calendar) when they have just been made responsible.
    const lc = x => String(x || '').trim().toLowerCase();
    if (data.owner && lc(data.owner) !== lc(a && a.owner) && lc(data.owner) !== lc(me && me.name)) {
      api('/api/notify', { method: 'POST', body: { type: 'approval_assigned', approval: { title, kind: f.kind, owner: data.owner, stage: f.stage, authority: f.authority, nextDate: f.nextDate, nextAction: f.nextAction, assignedBy: me && me.name } } }).catch(() => {});
    }
    closeModal();
    toast(a ? 'Saved.' : 'Now tracking it.', 'success');
  };

  const remove = async () => {
    if (!await dialog.confirm({ title: 'Stop tracking this?', message: '“' + a.title + '” and its follow-up log will be deleted.', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.approvals = d.approvals.filter(x => x.id !== a.id); });
    closeModal();
  };

  const missing = papers.filter(p => p.state === 'needed').length;
  const ro = !canEdit;       // somebody who may look but not change
  const peopleOpts = allPeople(doc);

  return (
    <Modal onClose={closeModal} maxWidth={760}>
      <ModalHead eyebrow={a ? 'Approvals & certificates' : 'New follow-up'} title={a ? a.title : 'Track an approval / certificate'} onClose={closeModal} />
      <div className="modal-body ap-modal">
        <div>
          <label className="field-label" htmlFor="ap_title">What are we getting? *</label>
          <input ref={titleRef} className="field-input" id="ap_title" value={f.title} maxLength={200} disabled={ro || !manage} placeholder="e.g. GeM verification — Ledgeop software" onChange={set('title')} />
        </div>
        <div className="field-row">
          <div><label className="field-label" htmlFor="ap_kind">Type</label>
            <Select className="field-select" id="ap_kind" value={f.kind} disabled={ro || !manage} onChange={e => changeKind(e.target.value)}>
              {APPROVAL_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select></div>
          {f.kind === 'other'
            ? <div><label className="field-label" htmlFor="ap_kl">What kind?</label><input className="field-input" id="ap_kl" value={f.kindLabel} maxLength={60} disabled={ro || !manage} placeholder="e.g. ISO 27001, Trademark" onChange={set('kindLabel')} /></div>
            : <div><label className="field-label" htmlFor="ap_auth">Office / authority</label><input className="field-input" id="ap_auth" value={f.authority} maxLength={120} disabled={ro} placeholder={f.kind === 'copyright' ? 'Copyright Office, Delhi' : f.kind === 'stqc' ? 'STQC Directorate' : 'GeM portal'} onChange={set('authority')} /></div>}
        </div>
        {f.kind === 'other' && <div><label className="field-label" htmlFor="ap_auth2">Office / authority</label><input className="field-input" id="ap_auth2" value={f.authority} maxLength={120} disabled={ro} onChange={set('authority')} /></div>}
        <div className="field-row">
          <div><label className="field-label" htmlFor="ap_ref">Application / file number</label><input className="field-input mono" id="ap_ref" value={f.refNo} maxLength={80} disabled={ro} placeholder="Once it is filed" onChange={set('refNo')} /></div>
          <div><label className="field-label" htmlFor="ap_proj">For which project / product</label>
            <Select className="field-select" id="ap_proj" value={f.projectId} disabled={ro || !manage} onChange={set('projectId')}>
              <option value="">— none —</option>
              {doc.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select></div>
        </div>

        <div className="ap-sec"><div className="ap-sec-title">Who is responsible</div>
          <div className="field-row">
            <div><label className="field-label" htmlFor="ap_owner">Given to (jimma)</label>
              <input className="field-input" id="ap_owner" list="teamList" value={f.owner} maxLength={120} disabled={ro || !manage} placeholder="Name" onChange={set('owner')} /></div>
            <div><label className="field-label" htmlFor="ap_stage">Where it stands</label>
              <Select className="field-select" id="ap_stage" value={f.stage} disabled={ro} onChange={set('stage')}>
                {APPROVAL_STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select></div>
          </div>
          <div><label className="field-label" htmlFor="ap_help">Also helping</label>
            <PeoplePicker id="ap_help" value={f.helpers} onChange={v => setF(p => ({ ...p, helpers: v }))} options={peopleOpts} placeholder="Type a name…" /></div>
          <div className="field-row">
            <div><label className="field-label" htmlFor="ap_target">Needed by</label><input className="field-input mono" id="ap_target" type="date" value={f.target} disabled={ro} onChange={set('target')} /></div>
            <div />
          </div>
        </div>

        <div className="ap-sec"><div className="ap-sec-title">Next follow-up</div>
          <div className="field-row">
            <div><label className="field-label" htmlFor="ap_nd">Follow up on</label><input className="field-input mono" id="ap_nd" type="date" value={f.nextDate} disabled={ro} onChange={set('nextDate')} /></div>
            <div><label className="field-label" htmlFor="ap_na">What to do then</label><input className="field-input" id="ap_na" value={f.nextAction} maxLength={300} disabled={ro} placeholder="e.g. Call STQC about the test slot" onChange={set('nextAction')} /></div>
          </div>
        </div>

        <div className="ap-sec">
          <div className="ap-sec-title">Impediments — where it is stuck {blockers.filter(b => !b.resolvedAt).length > 0 && <span className="ap-count bad">{blockers.filter(b => !b.resolvedAt).length} open</span>}</div>
          {blockers.map(b => (
            <div key={b.id} className={'ap-row ap-blk' + (b.resolvedAt ? ' resolved' : '')}>
              <input className="field-input" value={b.text} maxLength={400} disabled={ro} placeholder="What is stuck? e.g. Test report not issued yet" onChange={e => upBlock(b.id, { text: e.target.value })} />
              <input className="field-input" value={b.with} maxLength={160} disabled={ro} placeholder="Stuck with (office / person)" onChange={e => upBlock(b.id, { with: e.target.value })} />
              <input className="field-input" list="teamList" value={b.owner} maxLength={120} disabled={ro} placeholder="Who will clear it" onChange={e => upBlock(b.id, { owner: e.target.value })} />
              <label className="ap-check" title="Mark this impediment as cleared"><input type="checkbox" checked={!!b.resolvedAt} disabled={ro} onChange={e => upBlock(b.id, { resolvedAt: e.target.checked ? today() : null })} /> cleared{b.resolvedAt ? ' ' + b.resolvedAt.slice(5) : ''}</label>
              {!ro && <button className="chev" title="Remove" onClick={() => setBlockers(l => l.filter(x => x.id !== b.id))}><Icon name="close" /></button>}
            </div>
          ))}
          {!ro && <button className="btn-ghost ap-add" onClick={() => setBlockers(l => [...l, { id: newId(), text: '', with: '', owner: '', since: today(), resolvedAt: null }])}><Icon name="plus" /> Add an impediment</button>}
        </div>

        <div className="ap-sec">
          <div className="ap-sec-title">Papers required {papers.length > 0 && <span className={'ap-count' + (missing ? ' warn' : ' ok')}>{papers.length - missing}/{papers.length} ready</span>}</div>
          {papers.map(p => (
            <div key={p.id} className={'ap-row ap-paper st-' + p.state}>
              <input className="field-input" value={p.name} maxLength={160} disabled={ro} placeholder="Paper / document" onChange={e => upPaper(p.id, { name: e.target.value })} />
              <Select className="field-select" aria-label="Status" value={p.state} disabled={ro} onChange={e => upPaper(p.id, { state: e.target.value })}>
                {PAPER_STATES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
              <input className="field-input" list="teamList" value={p.who} maxLength={120} disabled={ro} placeholder="Who arranges" onChange={e => upPaper(p.id, { who: e.target.value })} />
              <input className="field-input mono" type="date" aria-label="Needed by" value={p.due} disabled={ro} onChange={e => upPaper(p.id, { due: e.target.value })} />
              {!ro && <button className="chev" title="Remove" onClick={() => setPapers(l => l.filter(x => x.id !== p.id))}><Icon name="close" /></button>}
            </div>
          ))}
          {!ro && (
            <div className="ap-add-row">
              <button className="btn-ghost ap-add" onClick={() => setPapers(l => [...l, paperRow('')])}><Icon name="plus" /> Add a paper</button>
              {(PAPER_TEMPLATES[f.kind] || []).length > 0 && <button className="btn-ghost ap-add" onClick={addStarter} title="Typical papers for this type — edit them, every office asks slightly different ones">Add starter checklist</button>}
            </div>
          )}
        </div>

        <div className="ap-sec">
          <div className="ap-sec-title">Follow-up log</div>
          {!ro && <textarea ref={logRef} className="field-textarea" value={note} maxLength={2000} placeholder="What did you follow up on today? Who did you talk to, what did they say…" onChange={e => setNote(e.target.value)} />}
          {a && (a.comments || []).length > 0 && (
            <div className="ap-log">
              {a.comments.slice().reverse().map(m => <div key={m.id} className="ap-log-row"><div className="ap-log-by">{m.byName || m.by} · {fmtWhen(m.at)}</div><div>{m.text}</div></div>)}
            </div>
          )}
          {a && (a.history || []).length > 0 && (
            <div className="ap-hist">{a.history.slice().reverse().slice(0, 6).map((h, i) => <div key={i}>{stageLabel(h.from)} → <b>{stageLabel(h.to)}</b> · {h.byName} · {fmtWhen(h.at)}</div>)}</div>
          )}
        </div>
      </div>
      <div className="modal-foot">
        {a && manage && <button className="btn-danger" onClick={remove} style={{ marginRight: 'auto' }}><Icon name="trash" /> Delete</button>}
        <button className="btn-ghost" onClick={closeModal}>{ro ? 'Close' : 'Cancel'}</button>
        {!ro && <button className="btn-primary" onClick={save}>{a ? 'Save' : 'Start tracking'}</button>}
      </div>
    </Modal>
  );
}
