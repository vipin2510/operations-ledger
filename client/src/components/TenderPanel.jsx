import { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from './Icon.jsx';

// GeM tenders only: upload the tender document and the AI reads out what it asks — who can bid (turnover, experience, company age,
// certificates), what is to be supplied, the papers to attach, the dates and the fees. Each condition is a badge; click one for its detail.
export const KIND_LABEL = { turnover: 'Turnover', experience: 'Experience', company_age: 'Company age', certification: 'Certificates', technical: 'Specification', location: 'Place / local', other: 'Other condition' };
const MAX_BYTES = 13 * 1024 * 1024;

const toBase64 = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onerror = () => reject(new Error('Could not read the file.'));
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.readAsDataURL(file);
});

// The badges for a tender: one per criterion, then the four groups. → [{ id, label, cls, count? }]
export function tenderBadges(t) {
  if (!t) return [];
  const b = (t.criteria || []).map((c, i) => ({ id: 'c' + i, label: c.short, cls: c.kind, mandatory: c.mandatory }));
  if ((t.items || []).length) b.push({ id: 'items', label: 'Items & services', cls: 'group', count: t.items.length });
  if ((t.documents || []).length) b.push({ id: 'docs', label: 'Documents to attach', cls: 'group', count: t.documents.length });
  if ((t.fees || []).length) b.push({ id: 'fees', label: 'Fees & money', cls: 'group', count: t.fees.length });
  if ((t.dates || []).length) b.push({ id: 'dates', label: 'Dates', cls: 'group', count: t.dates.length });
  return b;
}

function Detail({ t, id }) {
  if (id && id[0] === 'c' && /^c\d+$/.test(id)) {
    const c = t.criteria[Number(id.slice(1))];
    if (!c) return null;
    return (
      <div className="tn-detail">
        <div className="tn-detail-h"><span className={'tn-b ' + c.kind}>{KIND_LABEL[c.kind]}</span> {c.mandatory ? <b>Required</b> : <i>Preferred</i>}</div>
        <p>{c.text || c.short}</p>
      </div>
    );
  }
  if (id === 'items') return <div className="tn-detail"><div className="tn-detail-h"><b>What is to be supplied</b></div><ul>{t.items.map((i, k) => <li key={k}><b>{i.name}</b>{i.quantity ? ' · ' + i.quantity : ''}{i.spec ? <span className="tn-sub"> — {i.spec}</span> : null}</li>)}</ul></div>;
  if (id === 'docs') return <div className="tn-detail"><div className="tn-detail-h"><b>Documents the bidder must attach</b></div><ul>{t.documents.map((d, k) => <li key={k}>{d}</li>)}</ul></div>;
  if (id === 'fees') return <div className="tn-detail"><div className="tn-detail-h"><b>Fees & money</b></div><ul>{t.fees.map((d, k) => <li key={k}>{d.label}: <b>{d.value}</b></li>)}</ul></div>;
  if (id === 'dates') return <div className="tn-detail"><div className="tn-detail-h"><b>Key dates</b></div><ul>{t.dates.map((d, k) => <li key={k}>{d.label}: <b>{d.date}</b></li>)}</ul></div>;
  return null;
}

export function TenderPanel({ tender, onChange, canEdit = true }) {
  const toast = useToast();
  const dialog = useDialog();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState('');

  const upload = async file => {
    if (!file) return;
    if (file.size > MAX_BYTES) { toast('That file is over 13 MB. Upload only the pages with eligibility and scope.', 'error', 7000); return; }
    const mime = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
    if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(mime)) { toast('Upload the tender as a PDF, or a PNG / JPG photo of it.', 'error', 6000); return; }
    setBusy(true);
    try {
      const data = await toBase64(file);
      const r = await api('/api/tender', { method: 'POST', body: { name: file.name, mime, data } });
      if (!r.ok) { toast(r.data.error || 'Could not read the tender.', 'error', 8000); return; }
      onChange(r.data.tender); setOpen('');
      toast('Tender read — ' + r.data.tender.criteria.length + ' conditions found. Check them against the document, then save the project.', 'success', 7000);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!await dialog.confirm({ title: 'Remove the tender details?', message: 'The criteria read from the tender are removed from this project. You can upload the document again.', confirmLabel: 'Remove', danger: true })) return;
    onChange(null); setOpen('');
  };

  const badges = tenderBadges(tender);
  return (
    <div className="tn">
      <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf" style={{ display: 'none' }} onChange={e => { upload(e.target.files[0]); e.target.value = ''; }} />
      {!tender ? (
        <button type="button" className="tn-drop" disabled={busy || !canEdit} onClick={() => fileRef.current && fileRef.current.click()}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(e.dataTransfer.files[0]); }}>
          <Icon name="spark" />
          <b>{busy ? 'Reading the tender… this can take up to a minute' : 'Upload the tender — the AI finds its criteria'}</b>
          <span>PDF or photo, up to 13 MB. Turnover, company age, experience, certificates, items, documents, dates and fees show up as badges.</span>
        </button>
      ) : (
        <>
          <div className="tn-head">
            <div>
              <div className="tn-title">{tender.title || 'Tender'}</div>
              <div className="tn-meta">{[tender.bidNo, tender.department].filter(Boolean).join(' · ')}{tender.closing ? ' · closes ' + tender.closing : ''}</div>
              <div className="tn-meta">{tender.fileName}{tender.at ? ' · read ' + tender.at.slice(0, 10) : ''}{tender.by ? ' by ' + tender.by : ''}</div>
            </div>
            {canEdit && <div className="tn-acts">
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>{busy ? 'Reading…' : 'Replace'}</button>
              <button type="button" className="btn-ghost" onClick={remove}>Remove</button>
            </div>}
          </div>
          {tender.summary && <p className="tn-summary">{tender.summary}</p>}
          <div className="tn-badges" role="group" aria-label="Tender conditions">
            {badges.map(b => (
              <button type="button" key={b.id} className={'tn-b ' + b.cls + (open === b.id ? ' on' : '') + (b.mandatory === false ? ' soft' : '')} aria-pressed={open === b.id} onClick={() => setOpen(o => (o === b.id ? '' : b.id))}>
                {b.label}{b.count ? <span className="tn-n">{b.count}</span> : null}
              </button>
            ))}
            {!badges.length && <span className="tn-meta">No conditions were found in this document.</span>}
          </div>
          {open ? <Detail t={tender} id={open} /> : badges.length > 0 && <div className="tn-hint">Click a badge to see its detail.</div>}
          <div className="tn-hint">Read by AI — always check the figures against the tender itself.</div>
        </>
      )}
    </div>
  );
}
