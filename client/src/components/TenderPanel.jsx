import { useEffect, useRef, useState } from 'react';
import { useTenderJobs } from '../context/TenderJobsContext.jsx';
import { TenderManual } from './TenderManual.jsx';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from './Icon.jsx';
import { CATEGORY_LABEL } from '../../../shared/tender.js';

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
const okDocs = t => (t.scope || []).filter(a => a.ok);
const allOf = (t, k) => okDocs(t).flatMap(a => (a[k] || []).map(x => ({ x, from: a.title })));
export function tenderBadges(t) {
  if (!t) return [];
  const b = (t.criteria || []).map((c, i) => ({ id: 'c' + i, label: c.short, cls: c.kind, mandatory: c.mandatory }));
  if ((t.items || []).length) b.push({ id: 'items', label: 'Items & services', cls: 'group', count: t.items.length });
  if ((t.documents || []).length) b.push({ id: 'docs', label: 'Documents to attach', cls: 'group', count: t.documents.length });
  if ((t.fees || []).length) b.push({ id: 'fees', label: 'Fees & money', cls: 'group', count: t.fees.length });
  if ((t.dates || []).length) b.push({ id: 'dates', label: 'Dates', cls: 'group', count: t.dates.length });
  if ((t.info || []).length) b.push({ id: 'info', label: 'Buyer & terms', cls: 'group', count: t.info.length });
  if (okDocs(t).length) b.push({ id: 'scope', label: 'Scope of work', cls: 'scope', count: allOf(t, 'deliverables').length || okDocs(t).length });
  if (allOf(t, 'penalties').length) b.push({ id: 'penalties', label: 'Penalties & SLA', cls: 'scope', count: allOf(t, 'penalties').length });
  if (allOf(t, 'schedule').length) b.push({ id: 'schedule', label: 'Delivery schedule', cls: 'scope', count: allOf(t, 'schedule').length });
  if (allOf(t, 'conditions').length) b.push({ id: 'terms', label: 'Buyer’s conditions', cls: 'scope', count: allOf(t, 'conditions').length });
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
  if (id === 'info') return <div className="tn-detail"><div className="tn-detail-h"><b>Buyer & terms</b></div><ul>{t.info.map((d, k) => <li key={k}>{d.label}: <b>{d.value}</b></li>)}</ul></div>;
  if (id === 'scope') return (
    <div className="tn-detail">
      <div className="tn-detail-h"><b>Scope of work</b> <span className="tn-sub">read from the documents linked in the tender</span></div>
      {okDocs(t).map((a, k) => (
        <div key={k} className="tn-doc">
          <div><b>{a.title || 'Document'}</b> <a className="tn-link" href={a.url} target="_blank" rel="noreferrer noopener">open</a></div>
          {a.summary && <p>{a.summary}</p>}
          {a.deliverables.length > 0 && <ul>{a.deliverables.map((d, j) => <li key={j}>{d}</li>)}</ul>}
        </div>
      ))}
    </div>
  );
  const LISTS = { penalties: ['Penalties, damages & SLA', 'penalties'], terms: ['Buyer’s conditions', 'conditions'] };
  if (LISTS[id]) return <div className="tn-detail"><div className="tn-detail-h"><b>{LISTS[id][0]}</b></div><ul>{allOf(t, LISTS[id][1]).map((r, k) => <li key={k}>{r.x}{r.from ? <span className="tn-sub"> — {r.from}</span> : null}</li>)}</ul></div>;
  if (id === 'schedule') return <div className="tn-detail"><div className="tn-detail-h"><b>Delivery, installation & training schedule</b></div><ul>{allOf(t, 'schedule').map((r, k) => <li key={k}>{r.x.label}: <b>{r.x.when}</b></li>)}</ul></div>;
  return null;
}

// The one-page brief as plain text, to paste into WhatsApp or a mail.
export function briefText(t) {
  const b = t && t.brief; if (!b) return '';
  const out = [];
  const sec = (h, rows) => { if (rows.length) out.push('', h, ...rows); };
  out.push([t.title, t.bidNo].filter(Boolean).join(' — '));
  if (b.overview) out.push('', b.overview);
  sec('KEY FACTS', b.keyFacts.map(d => '• ' + d.label + ': ' + d.value));
  const el = b.eligibility || {};
  sec('ELIGIBILITY — VENDOR (BIDDER)', (el.vendor || []).map(d => '• ' + d.criterion + ': ' + d.requirement));
  sec('ELIGIBILITY — OEM (MANUFACTURER)', (el.oem || []).map(d => '• ' + d.criterion + ': ' + d.requirement));
  sec('ELIGIBILITY — VENDOR OR OEM (WORDING UNCLEAR)', (el.either || []).map(d => '• ' + d.criterion + ': ' + d.requirement));
  sec('MARKS', b.marks.map(d => '• ' + d.parameter + ' — ' + d.marks + (d.note ? ' (' + d.note + ')' : '')));
  sec('WHERE THE DOCUMENTS DISAGREE', b.conflicts.map(d => '• ' + d.topic + ': ' + d.detail));
  sec('NOT STATED IN THE DOCUMENTS', b.missing.map(d => '• ' + d));
  sec('BEFORE YOU SPEND ON EMD AND AFFIDAVITS', b.nextSteps.map(d => '• ' + d));
  return out.join('\n');
}

const ELIG = [['vendor', 'Vendor (bidder)'], ['oem', 'OEM (manufacturer)'], ['either', 'Vendor or OEM — the wording does not say which']];
function BriefView({ tender }) {
  const b = tender.brief; const toast = useToast();
  if (!b) return null;
  const copy = async () => { try { await navigator.clipboard.writeText(briefText(tender)); toast('Brief copied.', 'success'); } catch { toast('Could not copy — select the text instead.', 'error'); } };
  const el = b.eligibility || {};
  const mustHave = b.mustHave || [], benchmarks = b.benchmarks || [], otherTerms = b.otherTerms || [];
  return (
    <div className="tn-brief">
      <div className="tn-brief-h"><b>Bid brief</b><button type="button" className="btn-ghost" onClick={copy}>Copy as text</button></div>
      {b.overview && <p className="tn-overview">{b.overview}</p>}
      {(mustHave.length > 0 || benchmarks.length > 0 || otherTerms.length > 0) && (
        <div className="tn-sec"><div className="tn-sec-h">At a glance</div>
          <table className="tn-tbl"><tbody>
            {mustHave.length > 0 && <tr><th>Must-haves</th><td>{mustHave.join(' · ')}</td></tr>}
            {benchmarks.length > 0 && <tr><th>Benchmarks</th><td>{benchmarks.map(x => x.label + ': ' + x.value).join(' · ')}</td></tr>}
            {otherTerms.length > 0 && <tr><th>Other terms</th><td>{otherTerms.join(' · ')}</td></tr>}
          </tbody></table></div>
      )}
      {b.keyFacts.length > 0 && <table className="tn-tbl"><tbody>{b.keyFacts.map((d, i) => <tr key={i}><th>{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>}
      {ELIG.map(([k, label]) => (el[k] || []).length > 0 && (
        <div key={k} className="tn-sec"><div className="tn-sec-h">Eligibility — {label}</div>
          <table className="tn-tbl"><tbody>{el[k].map((d, i) => <tr key={i}><th>{d.criterion}</th><td>{d.requirement}</td></tr>)}</tbody></table></div>
      ))}
      {b.marks.length > 0 && <div className="tn-sec"><div className="tn-sec-h">Marks</div>
        <table className="tn-tbl"><tbody>{b.marks.map((d, i) => <tr key={i}><th>{d.parameter}</th><td><b>{d.marks}</b>{d.note ? <span className="tn-sub"> — {d.note}</span> : null}</td></tr>)}</tbody></table></div>}
      {b.conflicts.length > 0 && <div className="tn-sec warn"><div className="tn-sec-h">Where the documents disagree</div>
        <ul>{b.conflicts.map((d, i) => <li key={i}><b>{d.topic}:</b> {d.detail}</li>)}</ul></div>}
      {b.missing.length > 0 && <div className="tn-sec warn"><div className="tn-sec-h">Not stated in the documents</div><ul>{b.missing.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
      {b.nextSteps.length > 0 && <div className="tn-sec"><div className="tn-sec-h">Before you spend on EMD and affidavits</div><ul>{b.nextSteps.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
    </div>
  );
}

// The tender as badges you can click — shown in the project form and (read-only) when a project is opened in the pipeline list.
export function TenderView({ tender, actions = null }) {
  const [open, setOpen] = useState('');
  const badges = tenderBadges(tender);
  return (
    <div className="tn-view">
      <div className="tn-head">
        <div>
          <div className="tn-title">{tender.title || 'Tender'}</div>
          <div className="tn-meta">{[tender.bidNo, tender.department].filter(Boolean).join(' · ')}{tender.closing ? ' · closes ' + tender.closing : ''}</div>
          {(tender.category || tender.state || tender.sector || tender.country) && <div className="tn-meta">{[CATEGORY_LABEL[tender.category], tender.sector, tender.state, tender.country].filter(Boolean).join(' · ')}</div>}
          <div className="tn-meta">{tender.fileName}{tender.at ? ' · read ' + tender.at.slice(0, 10) : ''}{tender.by ? ' by ' + tender.by : ''}</div>
        </div>
        {actions}
      </div>
      {tender.brief ? <BriefView tender={tender} /> : (tender.summary && <p className="tn-summary">{tender.summary}</p>)}
      {(tender.scope || []).some(a => !a.ok) && (
        <div className="tn-warn">Could not read {(tender.scope || []).filter(a => !a.ok).length} linked document(s) — open them yourself or upload them:
          {(tender.scope || []).filter(a => !a.ok).map((a, k) => <div key={k}><a className="tn-link" href={a.url} target="_blank" rel="noreferrer noopener">{a.title || 'document'}</a> <span className="tn-sub">({a.error})</span></div>)}
        </div>
      )}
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
    </div>
  );
}

// `ctx` says which project this panel belongs to ('p:<id>' or 'new:<n>'): that is how a tender read in the background finds its way back.
// onChange gets a tender the AI just read (the form fills itself from it); onEdit gets hand-made changes.
// mode: 'ai' = only the upload, 'manual' = only the typed-in filler (the caller shows the tabs); leave out to show a small switch here.
export function TenderPanel({ tender, onChange, onEdit, canEdit = true, ctx = 'new:0', who = '', mode }) {
  const toast = useToast();
  const { jobs, start, take, watch } = useTenderJobs();
  const [pick, setView] = useState('ai');            // 'ai' (upload, the default) | 'manual'
  const view = mode || pick;
  const job = jobs.find(j => j.ctx === ctx);
  const latest = useRef({ onChange, take, toast });
  latest.current = { onChange, take, toast };
  useEffect(() => watch(ctx), [ctx, watch]);          // while this panel is open the job is shown here, not in the tray
  useEffect(() => {
    if (!job) return;
    const L = latest.current;
    if (job.status === 'done' && job.tender) {
      L.onChange(job.tender); L.take(job.id); setOpen('');
      const sc = job.tender.scope || [];
      L.toast('Tender read — ' + job.tender.criteria.length + ' conditions found' + (sc.length ? ', ' + sc.filter(a => a.ok).length + ' of ' + sc.length + ' linked documents read' : '') + '. Check them against the document, then save the project.', 'success', 8000);
    } else if (job.status === 'error') { L.toast(job.error || 'Could not read the tender.', 'error', 9000); L.take(job.id); }
  }, [job && job.status]);   // eslint-disable-line react-hooks/exhaustive-deps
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
      const r = await start(ctx, file.name, mime, data);
      if (!r.ok) { toast(r.error, 'error', 8000); return; }
      toast('Reading the tender in the background — you can keep working.', 'success', 5000);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!await dialog.confirm({ title: 'Remove the tender details?', message: 'The criteria read from the tender are removed from this project. You can upload the document again.', confirmLabel: 'Remove', danger: true })) return;
    onChange(null); setOpen('');
  };

  const badges = tenderBadges(tender);
  const running = job && job.status === 'running';
  return (
    <div className="tn">
      {canEdit && !mode && (
        <div className="tn-mode" role="group" aria-label="How to fill the tender details">
          <button type="button" className={view === 'ai' ? 'on' : ''} aria-pressed={view === 'ai'} onClick={() => setView('ai')}>AI uploader</button>
          <button type="button" className={view === 'manual' ? 'on' : ''} aria-pressed={view === 'manual'} onClick={() => setView('manual')}>Manual filler</button>
        </div>
      )}
      {view === 'manual' && canEdit ? <TenderManual key={(tender && tender.at) || 'blank'} tender={tender} who={who} onChange={onEdit || onChange} /> : <>
      <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf" style={{ display: 'none' }} onChange={e => { upload(e.target.files[0]); e.target.value = ''; }} />
      {running ? (
        <div className="tn-run">
          <b>Reading “{job.name}”…</b>
          <div className="tj-bar"><i style={{ width: Math.max(4, job.progress || 0) + '%' }} /></div>
          <div className="tj-step">{job.step || 'Working…'} <span>This runs in the background — you can close this window and carry on. It will show up in the box at the bottom right when ready.</span></div>
        </div>
      ) : !tender ? (
        <button type="button" className="tn-drop" disabled={busy || !canEdit} onClick={() => fileRef.current && fileRef.current.click()}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(e.dataTransfer.files[0]); }}>
          <Icon name="spark" />
          <b>{busy ? 'Reading the tender and its linked documents… this can take a minute or two' : 'Upload the tender — the AI finds its criteria'}</b>
          <span>PDF or photo, up to 13 MB. Turnover, company age, experience, certificates, items, documents, dates and fees show up as badges. For a GeM bid PDF the linked Scope of Work, specifications and buyer terms are downloaded and read too.</span>
        </button>
      ) : (
        <TenderView tender={tender} actions={canEdit && <div className="tn-acts">
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>{busy ? 'Reading…' : 'Replace'}</button>
              <button type="button" className="btn-ghost" onClick={remove}>Remove</button>
            </div>} />
      )}
      </>}
    </div>
  );
}
