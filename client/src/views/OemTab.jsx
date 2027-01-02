import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { formatINR, today } from '../lib/format.js';
import { OEM_STATUS, cleanOem } from '../../../shared/oem.js';

const LABEL = Object.fromEntries(OEM_STATUS);
const BLANK = { name: '', product: '', contact: '', phone: '', email: '', status: 'to_find', quote: '', notes: '' };

// The OEMs tab of a project: the manufacturers / authorised sources this tender depends on — who to call, and where the authorisation and the quote stand.
export function OemTab({ project: p, canEdit }) {
  const { commit } = useLedger();
  const toast = useToast();
  const dialog = useDialog();
  const [form, setForm] = useState(null);                       // null = closed, else the OEM being added / edited
  const list = p.oems || [];
  const ask = ((p.tender && p.tender.brief && p.tender.brief.eligibility && p.tender.brief.eligibility.oem) || []).filter(x => x && (x.requirement || x.criterion));
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const save = () => {
    const o = cleanOem({ ...form, updatedAt: today() });
    if (!o) { toast('Type the OEM’s name first.'); return; }
    commit(d => {
      const q = d.projects.find(x => x.id === p.id); if (!q) return;
      const arr = q.oems || [];
      const i = arr.findIndex(x => x.id === o.id);
      if (i >= 0) arr[i] = o; else arr.push(o);
      q.oems = arr; q.updatedAt = today();
    });
    setForm(null); toast('OEM saved.', 'success');
  };
  const setStatus = (id, status) => commit(d => { const q = d.projects.find(x => x.id === p.id); const o = q && (q.oems || []).find(x => x.id === id); if (o) { o.status = status; o.updatedAt = today(); } });
  const remove = async o => {
    if (!await dialog.confirm({ title: 'Remove this OEM?', message: '“' + o.name + '” will be removed from this project.', confirmLabel: 'Remove', danger: true })) return;
    commit(d => { const q = d.projects.find(x => x.id === p.id); if (q) q.oems = (q.oems || []).filter(x => x.id !== o.id); });
  };
  return (
    <>
      {ask.length > 0 && (
        <div className="oem-ask">
          <div className="detail-label" style={{ color: 'var(--copper)' }}>What the tender asks of the OEM</div>
          <ul className="tr-ul tick">{ask.slice(0, 8).map((x, i) => <li key={i}>{x.criterion ? <b>{x.criterion}: </b> : null}{x.requirement}</li>)}</ul>
        </div>
      )}
      <div className="detail-label" style={{ color: 'var(--copper)' }}>OEMs{list.length ? ` (${list.length})` : ''}</div>
      <div className="oem-list">
        {list.length ? list.map(o => (
          <div className="oem-card" key={o.id}>
            <div className="oem-top">
              <div className="oem-name">{o.name}{o.product && <small>{o.product}</small>}</div>
              {canEdit ? (
                <select className={'oem-status s-' + o.status} value={o.status} aria-label={'Status of ' + o.name} onChange={e => setStatus(o.id, e.target.value)}>
                  {OEM_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              ) : <span className={'oem-status s-' + o.status}>{LABEL[o.status]}</span>}
            </div>
            <div className="oem-meta">
              {o.contact && <span>👤 {o.contact}</span>}
              {o.phone && <a href={'tel:' + o.phone.replace(/\s/g, '')}>📞 {o.phone}</a>}
              {o.email && <a href={'mailto:' + o.email}>✉ {o.email}</a>}
              {o.quote > 0 && <span className="oem-quote">Quote {formatINR(o.quote)}</span>}
            </div>
            {o.notes && <div className="oem-notes">{o.notes}</div>}
            {canEdit && (
              <div className="oem-acts">
                <button className="btn-ghost" onClick={() => setForm({ ...o, quote: o.quote || '' })}><Icon name="pencil" /> Edit</button>
                <button className="btn-ghost" aria-label={'Remove ' + o.name} onClick={() => remove(o)}><Icon name="trash" /> Remove</button>
              </div>
            )}
          </div>
        )) : <div style={{ fontSize: 12, color: 'var(--ink-4)', padding: '4px 0' }}>No OEM yet. In your Claude chat say “find the OEMs this tender needs for [project name] and add them to ledgeop” — Claude reads the tender, adds each OEM here and notes where to get it.</div>}
      </div>
      {canEdit && !form && <button className="btn-secondary pd-addtask" onClick={() => setForm({ ...BLANK })}><Icon name="plus" /> Add an OEM</button>}
      {canEdit && form && (
        <div className="oem-form">
          <input className="field-input" autoFocus placeholder="OEM / manufacturer name" maxLength={160} value={form.name} onChange={e => set('name', e.target.value)} />
          <input className="field-input" placeholder="Item / product they supply" maxLength={200} value={form.product} onChange={e => set('product', e.target.value)} />
          <div className="oem-two">
            <input className="field-input" placeholder="Contact person" maxLength={120} value={form.contact} onChange={e => set('contact', e.target.value)} />
            <input className="field-input" placeholder="Phone" maxLength={40} value={form.phone} onChange={e => set('phone', e.target.value)} />
          </div>
          <input className="field-input" type="email" placeholder="Email" maxLength={160} value={form.email} onChange={e => set('email', e.target.value)} />
          <div className="oem-two">
            <Select value={form.status} onChange={e => set('status', e.target.value)}>{OEM_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            <input className="field-input" inputMode="numeric" placeholder="Quote ₹ (if any)" maxLength={14} value={form.quote} onChange={e => set('quote', e.target.value)} />
          </div>
          <textarea className="field-input" rows={3} placeholder="Notes — authorisation terms, lead time, what they said…" maxLength={1500} value={form.notes} onChange={e => set('notes', e.target.value)} />
          <div className="pd-addbtns" style={{ display: 'flex', gap: 8 }}>
            <button className="btn-primary" onClick={save}>Save OEM</button>
            <button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}
