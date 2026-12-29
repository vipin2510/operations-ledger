import { useRef, useState } from 'react';
import { Select } from './Select.jsx';
import { cleanTender, CRITERIA_KINDS } from '../../../shared/tender.js';

// Filling a tender by hand (the other half of "AI uploader / Manual filler"). The same shape the AI produces, so the badges look the same.
const KIND = { turnover: 'Turnover', experience: 'Experience', company_age: 'Company age', certification: 'Certificates', technical: 'Specification', location: 'Place / local', other: 'Other' };
const MANUAL_SCOPE = 'Scope of work (entered by hand)';
const lines = v => String(v || '').split('\n').map(x => x.trim()).filter(Boolean);
const pairs = v => lines(v).map(l => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, '']; }).filter(p => p[0] && p[1]);
const unpairs = rows => (rows || []).map(r => (r.label || '') + ': ' + (r.value != null ? r.value : r.date)).join('\n');

const fromTender = t => ({
  bidNo: (t && t.bidNo) || '', department: (t && t.department) || '', closing: (t && t.closing) || '', summary: (t && t.summary) || '',
  criteria: ((t && t.criteria) || []).map(c => ({ kind: c.kind, short: c.short, text: c.text, mandatory: c.mandatory })),
  documents: ((t && t.documents) || []).join('\n'),
  items: ((t && t.items) || []).map(i => [i.name, i.quantity, i.spec].filter((x, k) => k === 0 || x).join(' | ')).join('\n'),
  dates: unpairs(t && t.dates), fees: unpairs(t && t.fees), info: unpairs(t && t.info),
  scope: (((t && t.scope) || []).find(a => a.title === MANUAL_SCOPE) || { deliverables: [] }).deliverables.join('\n'),
});

export function TenderManual({ tender, onChange, who }) {
  const [d, setD] = useState(() => fromTender(tender));
  const base = useRef(tender);
  const push = next => {
    setD(next);
    const kept = ((base.current && base.current.scope) || []).filter(a => a.title !== MANUAL_SCOPE);
    const scope = lines(next.scope).length ? [...kept, { kind: 'scope', title: MANUAL_SCOPE, ok: true, summary: '', deliverables: lines(next.scope) }] : kept;
    onChange(cleanTender({
      ...(base.current || {}), fileName: (base.current && base.current.fileName) || 'entered by hand', at: (base.current && base.current.at) || new Date().toISOString(), by: (base.current && base.current.by) || who || '',
      title: (base.current && base.current.title) || '', estimatedValue: (base.current && base.current.estimatedValue) || 0,
      bidNo: next.bidNo, department: next.department, closing: /^\d{4}-\d{2}-\d{2}$/.test(next.closing) ? next.closing : '', summary: next.summary,
      criteria: next.criteria.filter(c => (c.short || '').trim() || (c.text || '').trim()),
      documents: lines(next.documents),
      items: lines(next.items).map(l => { const [name, quantity, spec] = l.split('|').map(x => x.trim()); return { name, quantity: quantity || '', spec: spec || '' }; }),
      dates: pairs(next.dates).map(([label, date]) => ({ label, date })), fees: pairs(next.fees).map(([label, value]) => ({ label, value })), info: pairs(next.info).map(([label, value]) => ({ label, value })),
      scope,
    }));
  };
  const set = k => e => push({ ...d, [k]: e.target.value });
  const setCrit = (i, patch) => push({ ...d, criteria: d.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <div className="tn-man">
      <div className="row2">
        <input className="field-input" placeholder="Bid no (GEM/2026/B/…)" value={d.bidNo} maxLength={80} onChange={set('bidNo')} />
        <input className="field-input" placeholder="Department / buyer" value={d.department} maxLength={200} onChange={set('department')} />
        <input className="field-input mono" type="date" aria-label="Bid closing date" title="Bid closing date" value={d.closing} onChange={set('closing')} />
      </div>
      <textarea className="field-textarea" placeholder="Short summary — what the buyer wants and who can bid" value={d.summary} maxLength={800} onChange={set('summary')} />

      <h4>Who can bid (each one becomes a badge)</h4>
      {d.criteria.map((c, i) => (
        <div className="crit" key={i}>
          <Select className="field-select" aria-label="Kind" value={c.kind} onChange={e => setCrit(i, { kind: e.target.value })}>{CRITERIA_KINDS.map(k => <option key={k} value={k}>{KIND[k]}</option>)}</Select>
          <input className="field-input" aria-label="Badge label" placeholder="Badge, e.g. Turnover ₹1 Cr+" value={c.short} maxLength={48} onChange={e => setCrit(i, { short: e.target.value })} />
          <input className="field-input" aria-label="Condition in words" placeholder="The condition in words" value={c.text} maxLength={600} onChange={e => setCrit(i, { text: e.target.value })} />
          <label style={{ fontSize: 12 }}><input type="checkbox" checked={c.mandatory !== false} onChange={e => setCrit(i, { mandatory: e.target.checked })} /> Required</label>
          <button type="button" className="chev" aria-label="Remove this condition" onClick={() => push({ ...d, criteria: d.criteria.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <div><button type="button" className="btn-ghost" onClick={() => push({ ...d, criteria: [...d.criteria, { kind: 'turnover', short: '', text: '', mandatory: true }] })}>+ Add a condition</button></div>

      <h4>What is to be supplied — one per line: name | quantity | spec</h4>
      <textarea className="field-textarea" value={d.items} onChange={set('items')} />
      <h4>Documents to attach — one per line</h4>
      <textarea className="field-textarea" value={d.documents} onChange={set('documents')} />
      <h4>Scope of work — one point per line</h4>
      <textarea className="field-textarea" value={d.scope} onChange={set('scope')} />
      <div className="row2">
        <div><h4>Dates — label: date</h4><textarea className="field-textarea" placeholder={'Pre-bid meeting: 28-12-2026 12:00\nBid opening: 12-01-2027'} value={d.dates} onChange={set('dates')} /></div>
        <div><h4>Fees &amp; money — label: amount</h4><textarea className="field-textarea" placeholder={'EMD: ₹1,13,700\nPayment: 45 days'} value={d.fees} onChange={set('fees')} /></div>
        <div><h4>Buyer &amp; terms — label: value</h4><textarea className="field-textarea" placeholder={'Contract period: 1 month 15 days\nBuyer email: x@gov.in'} value={d.info} onChange={set('info')} /></div>
      </div>
    </div>
  );
}
