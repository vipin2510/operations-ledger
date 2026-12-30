import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon.jsx';
import { TenderView } from '../components/TenderPanel.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useLedger } from '../context/LedgerContext.jsx';
import { api, apiFileUrl } from '../lib/api.js';
import { formatINR, formatDueDate } from '../lib/format.js';
import { typeLabel, emdOf, valueOf, mustHaves, benchmarkRows, otherTerms, pdfLinks, searchText } from '../lib/tenderSheet.js';

const TYPES = [['', 'All types'], ['ai', 'AI'], ['non_ai', 'Non-AI'], ['work_order', 'Work order']];

// The tender PDF beside the list. GeM does not let its pages be shown inside another site, so ledgeop shows the copy it downloaded when it read the tender.
function PdfPanel({ item, onClose }) {
  const [state, setState] = useState({ loading: !!item.hasPdf, url: '', failed: false });
  useEffect(() => {
    document.body.classList.add('pd-open');
    return () => document.body.classList.remove('pd-open');
  }, []);
  useEffect(() => {
    let url = '', alive = true;
    if (!item.hasPdf) { setState({ loading: false, url: '', failed: false }); return undefined; }
    setState({ loading: true, url: '', failed: false });
    apiFileUrl('/api/tender-inbox?pdf=' + encodeURIComponent(item.id)).then(r => { if (!alive) return; if (r.ok) { url = r.url; setState({ loading: false, url, failed: false }); } else setState({ loading: false, url: '', failed: true }); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [item.id, item.hasPdf]);
  useEffect(() => {
    const onKey = e => { if (e.key !== 'Escape' || e.defaultPrevented) return; e.preventDefault(); onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const t = item.tender || {};
  const links = pdfLinks(t);
  return (
    <aside className="pd pdf-pane" role="complementary" aria-label={'Tender PDF: ' + item.name}>
      <div className="pd-head">
        <div className="pd-title"><div className="pd-name" title={item.name}>{item.name}</div><div className="pd-client">{t.bidNo || 'Tender PDF'}</div></div>
        {state.url && <a className="btn-ghost" href={state.url} target="_blank" rel="noreferrer noopener">Open in new tab</a>}
        <button className="chev" aria-label="Close" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="pdf-body">
        {state.loading && <div className="dl-empty">Opening the PDF…</div>}
        {state.url && <iframe title={'Tender PDF: ' + item.name} src={state.url} className="pdf-frame" />}
        {!state.loading && !state.url && (
          <div className="pdf-none">
            <p>{state.failed ? 'ledgeop could not open its saved copy of this PDF.' : 'ledgeop has no saved copy of this PDF (Claude read it itself and sent only the details).'}</p>
            <p className="pdf-why">GeM’s own pages cannot be shown inside another site, so they open in a new tab:</p>
            {links.length ? links.map((l, k) => <a key={k} className="btn-secondary pdf-link" href={l.url} target="_blank" rel="noreferrer noopener">{l.label || 'Open the PDF on GeM'} ↗</a>) : <p>No PDF address was sent with this tender.</p>}
          </div>
        )}
      </div>
    </aside>
  );
}

const Bullets = ({ items, empty = '—', cls = '' }) => (items && items.length)
  ? <ul className={'tr-ul ' + cls}>{items.map((x, k) => <li key={k}>{x}</li>)}</ul>
  : <span className="tr-none">{empty}</span>;

// Tenders that Claude sent, as a sheet: one row each, the conditions as clear points. Keep adds it as a project, Discard drops it; both can be undone.
export function TenderReview({ onCount }) {
  const toast = useToast();
  const { reloadDoc } = useLedger();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const [pdfId, setPdfId] = useState('');

  const put = list => { setItems(list); if (onCount) onCount(list.filter(i => i.status === 'pending').length); };
  const load = useCallback(async () => { const r = await api('/api/tender-inbox'); if (r.ok) put(r.data.items || []); else setItems(prev => prev || []); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); const id = setInterval(load, 20000); return () => clearInterval(id); }, [load]);

  // The decision comes back as a toast with Undo, so the table only ever holds what still waits for a decision.
  const post = async (action, id) => {
    setBusy(id || action);
    const r = await api('/api/tender-inbox', { method: 'POST', body: { action, id } });
    setBusy('');
    if (!r.ok) { toast(r.data.error || 'Could not do that.', 'error', 6000); return null; }
    put(r.data.items || []);
    if (action !== 'discard') reloadDoc();      // a keep / undo adds or removes a project — show it in the pipeline
    return r.data;
  };
  // One toast for ten seconds: Undo cancels the decision; the toast that follows offers Redo for ten seconds, then it is final.
  const TEN = 10000;
  const decide = async (action, i) => {
    if (!await post(action, i.id)) return;
    const label = action === 'keep' ? '“' + i.name + '” added to GeM Tenders.' : 'Discarded “' + i.name + '”.';
    toast(label, 'success', TEN, { label: 'Undo', onClick: async () => {
      if (!await post('undo', i.id)) return;
      toast('Undone — “' + i.name + '” is back in the list.', 'success', TEN, { label: 'Redo', onClick: () => decide(action, i) });
    } });
  };
  const keepAll = async () => {
    const ids = (items || []).filter(i => i.status === 'pending').map(i => i.id);
    const d = await post('keepAll');
    if (!d) return;
    const keptIds = ids.filter(id => (d.items || []).some(x => x.id === id && x.status === 'kept'));
    toast(d.kept + ' tender' + (d.kept === 1 ? '' : 's') + ' added' + (d.failed ? ', ' + d.failed + ' could not be added' : '') + '.', d.failed ? 'error' : 'success', TEN, d.kept ? { label: 'Undo', onClick: async () => {
      let n = 0; for (const id of keptIds) if (await post('undo', id)) n++;
      if (n) toast('Undone — ' + n + ' tender' + (n === 1 ? ' is' : 's are') + ' back in the list.', 'success', TEN, { label: 'Redo', onClick: keepAll });
    } } : undefined);
  };

  const rows = useMemo(() => (items || [])
    .filter(i => i.status === 'pending' && (!type || (i.tender && i.tender.category) === type) && (!q.trim() || searchText(i).includes(q.trim().toLowerCase())))
    .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || String(b.at).localeCompare(String(a.at))), [items, type, q]);
  const pending = (items || []).filter(i => i.status === 'pending').length;
  const pdfItem = (items || []).find(i => i.id === pdfId);

  return (
    <div className="tr-page">
      <div className="tr-bar">
        <div className="tr-left"><b>{pending}</b> waiting for your decision</div>
        <div className="tm-tabs tr-tabs">{TYPES.map(([k, l]) => <button key={k} className={'tm-tab' + (type === k ? ' on' : '')} onClick={() => setType(k)}>{l}</button>)}</div>
        <input className="field-input tr-search" placeholder="Search bid, department, state…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search tenders" />
        <button className="btn-primary" disabled={!pending || busy === 'keepAll'} onClick={keepAll}>Keep all {pending || ''}</button>
      </div>
      {items === null ? <div className="dl-empty">Loading…</div> : rows.length === 0 ? (
        <div className="empty"><h3>{pending ? 'Nothing here with these filters' : 'All caught up'}</h3><p>{pending ? 'Change the filters above.' : 'In Claude say “add these tenders to ledgeop” and they will show up here to keep or discard.'}</p></div>
      ) : (
        <div className="tr-wrap">
          <table className="tr-tbl">
            <thead><tr>
              <th className="tr-act">Decision</th><th>Tender</th><th>Type</th><th>Where</th><th>Closing &amp; value</th>
              <th>Must-haves</th><th>Benchmarks</th><th>Other terms</th><th>PDF</th>
            </tr></thead>
            <tbody>
              {rows.map(i => {
                const t = i.tender || {};
                const d = t.closing ? formatDueDate(t.closing) : null;
                const must = mustHaves(t), bench = benchmarkRows(t), other = otherTerms(t), links = pdfLinks(t);
                const emd = emdOf(t);
                const val = valueOf(t);
                return (
                  <FragmentRow key={i.id}>
                    <tr className={'tr-row ' + i.status + (open === i.id ? ' open' : '')}>
                      <td className="tr-act">
                        <div className="tr-btns">
                          <button className="btn-primary tr-keep" disabled={busy === i.id} onClick={() => decide('keep', i)}><Icon name="check" /> Keep</button>
                          <button className="btn-secondary" disabled={busy === i.id} onClick={() => decide('discard', i)}><Icon name="close" /> Discard</button>
                        </div>
                        {i.exists && <div className="tr-dup" title="A project with this bid number is already in GeM Tenders — keeping it only updates that project">already a project</div>}
                      </td>
                      <td className="tr-name">
                        <button className="tr-link" onClick={() => setOpen(open === i.id ? '' : i.id)} aria-expanded={open === i.id}>{i.name}</button>
                        <div className="tr-bid mono">{t.bidNo || '—'}</div>
                        {t.department && <div className="tr-dept">{t.department}</div>}
                      </td>
                      <td><span className={'tr-type ' + (t.category || 'none')}>{typeLabel(t)}</span></td>
                      <td className="tr-where">{[t.sector, t.state, t.country].filter(Boolean).map((x, k) => <div key={k}>{x}</div>)}{!t.sector && !t.state && !t.country && '—'}</td>
                      <td className="tr-money">
                        <div>{t.closing || '—'}{d && <small className={'tr-due ' + d.status}>{d.text}</small>}</div>
                        <div className="tr-val"><small className="tr-vlabel">Total value</small>{val.amount ? formatINR(val.amount) : val.text || <span className="tr-nov">Not stated</span>}</div>
                        {emd && <div className="tr-emd"><small className="tr-vlabel">EMD</small>{emd}</div>}
                      </td>
                      <td className="tr-cell"><Bullets items={must} cls="tick" /></td>
                      <td className="tr-cell">{bench.length ? <ul className="tr-ul bm">{bench.map((b, k) => <li key={k}><b>{b.label}</b>{b.value ? <span>{b.value}</span> : null}</li>)}</ul> : <span className="tr-none">—</span>}</td>
                      <td className="tr-cell"><Bullets items={other} /></td>
                      <td className="tr-pdf">
                        <button className="tr-pdfbtn" onClick={() => setPdfId(pdfId === i.id ? '' : i.id)} aria-pressed={pdfId === i.id} title="Open the tender PDF beside the list"><Icon name="doc" /> View PDF</button>
                        {links.slice(1, 4).map((l, k) => <a key={k} className="tn-link tr-more" href={l.url} target="_blank" rel="noreferrer noopener">{l.label || 'Document'} ↗</a>)}
                      </td>
                    </tr>
                    {open === i.id && <tr className="tr-detail"><td colSpan={9}><TenderView tender={t} /></td></tr>}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pdfItem && <PdfPanel key={pdfItem.id} item={pdfItem} onClose={() => setPdfId('')} />}
    </div>
  );
}

// <tbody> children may be grouped without an extra DOM node
function FragmentRow({ children }) { return <>{children}</>; }
