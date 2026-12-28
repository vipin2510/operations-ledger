import { useEffect, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Modal, ModalHead } from '../components/Modal.jsx';
import { Select } from '../components/Select.jsx';
import { Icon } from '../components/Icon.jsx';
import { can } from '../lib/perms.js';
import { api } from '../lib/api.js';
import { newId, today } from '../lib/format.js';
import { fmtWhen } from '../lib/format.js';
import { APPROVAL_KINDS, PAPER_TEMPLATES, normalizeApproval } from '../lib/model.js';

const fuRow = (text = '') => ({ id: newId(), text, date: '', owner: '', done: false, doneAt: '', doneBy: '' });
// One follow-up per document the office usually asks for ("Get PAN card"), to be dated and handed out.
const tplRows = kind => (PAPER_TEMPLATES[kind] || []).map(n => fuRow('Get ' + n));
// Follow-ups that are still just the untouched template for an office (so changing the office can swap the list).
const isStarter = (fus, kind) => fus.every(x => !x.date && !x.owner && !x.done && (!x.text.trim() || (PAPER_TEMPLATES[kind] || []).some(n => 'Get ' + n === x.text)));

// A follow-up chain: the office, its documents, and as many follow-ups as needed — each with its own date and (optionally) its own person.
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
    projectId: a?.projectId || '', owner: a?.owner || '', stage: a?.stage || 'prep',
  });
  const [fus, setFus] = useState(() => (a ? a.followups : (tplRows(startKind).length ? tplRows(startKind) : [fuRow()])));
  const [note, setNote] = useState('');
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    const t = setTimeout(() => (focus === 'log' ? logRef : titleRef).current?.focus(), 60);
    return () => clearTimeout(t);
  }, [focus]);

  const changeKind = k => {
    setF(p => ({ ...p, kind: k }));
    if (!a && isStarter(fus, f.kind)) setFus(tplRows(k).length ? tplRows(k) : [fuRow()]);      // a new chain: swap the starter follow-ups
  };
  const addTemplate = () => {
    const have = new Set(fus.map(x => x.text.trim().toLowerCase()));
    const add = tplRows(f.kind).filter(x => !have.has(x.text.toLowerCase()));
    if (!add.length) { toast('The template follow-ups are already there.'); return; }
    setFus(l => [...l.filter(x => x.text.trim() || x.date || x.owner), ...add]);
  };
  const upFu = (id, patch) => setFus(l => l.map(x => (x.id === id ? { ...x, ...patch } : x)));

  const save = () => {
    const title = f.title.trim();
    if (!title) { toast('Give it a name first, e.g. “GeM verification — Ledgeop”.'); titleRef.current?.focus(); return; }
    const followups = fus.filter(x => x.text.trim() || x.date).map(x => ({ ...x, text: x.text.trim() || 'Follow up' }));
    const data = { ...f, title, followups };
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
      const first = followups.filter(x => !x.done && x.date).sort((x, y) => (x.date < y.date ? -1 : 1))[0];
      api('/api/notify', { method: 'POST', body: { type: 'approval_assigned', approval: { title, kind: f.kind, owner: data.owner, authority: f.authority, nextDate: first ? first.date : '', nextAction: first ? first.text : '', assignedBy: me && me.name } } }).catch(() => {});
    }
    closeModal();
    toast(a ? 'Saved.' : 'Now tracking it.', 'success');
  };

  const remove = async () => {
    if (!await dialog.confirm({ title: 'Stop tracking this?', message: '“' + a.title + '”, all its follow-ups and its log will be deleted.', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.approvals = d.approvals.filter(x => x.id !== a.id); });
    closeModal();
  };

  const openN = fus.filter(x => !x.done && (x.text.trim() || x.date)).length;
  const ro = !canEdit;       // somebody who may look but not change

  return (
    <Modal onClose={closeModal} maxWidth={760}>
      <ModalHead eyebrow={a ? 'Follow-up chain' : 'New follow-up chain'} title={a ? a.title : 'Start a follow-up chain'} onClose={closeModal} />
      <div className="modal-body ap-modal">
        <div>
          <label className="field-label" htmlFor="ap_title">What are we getting? *</label>
          <input ref={titleRef} className="field-input" id="ap_title" value={f.title} maxLength={200} disabled={ro || !manage} placeholder="e.g. GeM verification — Ledgeop software" onChange={set('title')} />
        </div>
        <div className="field-row">
          <div><label className="field-label" htmlFor="ap_kind">Office</label>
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
        <div><label className="field-label" htmlFor="ap_owner">Chain owner <span className="ap-opt">(optional — follow-ups below can each be with someone else)</span></label>
          <input className="field-input" id="ap_owner" list="teamList" value={f.owner} maxLength={120} disabled={ro || !manage} placeholder="Name" onChange={set('owner')} /></div>

        <div className="ap-sec">
          <div className="ap-sec-title">Follow-ups {openN > 0 && <span className="ap-count warn">{openN} open</span>}</div>
          <div className="ap-hint">Each follow-up — a call, a document to arrange — has its own date and can be with a different person. A dated follow-up goes onto that person’s Google Calendar.</div>
          {fus.map(x => (
            <div key={x.id} className={'ap-row ap-fu-edit' + (x.done ? ' resolved' : '')}>
              <label className="ap-check" title="Mark this follow-up done"><input type="checkbox" checked={x.done} disabled={ro} onChange={e => upFu(x.id, { done: e.target.checked })} /> done</label>
              <input className="field-input" value={x.text} maxLength={300} disabled={ro} placeholder="What to follow up on, e.g. Call STQC about the test slot" onChange={e => upFu(x.id, { text: e.target.value })} />
              <input className="field-input mono" type="date" aria-label="Follow-up date" value={x.date} disabled={ro} onChange={e => upFu(x.id, { date: e.target.value })} />
              <input className="field-input" list="teamList" value={x.owner} maxLength={120} disabled={ro} placeholder={f.owner ? 'With ' + f.owner : 'Who'} onChange={e => upFu(x.id, { owner: e.target.value })} />
              {!ro && <button className="chev" title="Remove" onClick={() => setFus(l => l.filter(q => q.id !== x.id))}><Icon name="close" /></button>}
            </div>
          ))}
          {!ro && (
            <div className="ap-add-row">
              <button className="btn-ghost ap-add" onClick={() => setFus(l => [...l, fuRow()])}><Icon name="plus" /> Add a follow-up</button>
              {(PAPER_TEMPLATES[f.kind] || []).length > 0 && <button className="btn-ghost ap-add" onClick={addTemplate} title="One follow-up per document this office usually asks for — date them, hand them out, delete what you do not need">Add the {f.kind === 'gem' ? 'GeM' : f.kind === 'stqc' ? 'STQC' : 'copyright'} documents</button>}
            </div>
          )}
        </div>

        <div className="ap-sec">
          <div className="ap-sec-title">Log — what was done</div>
          {!ro && <textarea ref={logRef} className="field-textarea" value={note} maxLength={2000} placeholder="What did you follow up on today? Who did you talk to, what did they say…" onChange={e => setNote(e.target.value)} />}
          {a && (a.comments || []).length > 0 && (
            <div className="ap-log">
              {a.comments.slice().reverse().map(m => <div key={m.id} className="ap-log-row"><div className="ap-log-by">{m.byName || m.by} · {fmtWhen(m.at)}</div><div>{m.text}</div></div>)}
            </div>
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
