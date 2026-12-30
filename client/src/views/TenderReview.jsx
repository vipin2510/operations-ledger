import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, ModalHead } from '../components/Modal.jsx';
import { Icon } from '../components/Icon.jsx';
import { TenderView } from '../components/TenderPanel.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useLedger } from '../context/LedgerContext.jsx';
import { api } from '../lib/api.js';
import { formatINR, formatDueDate } from '../lib/format.js';
import { typeLabel, emdOf, mustHaves, benchmarkLines, otherTerms, pdfLinks, searchText } from '../lib/tenderSheet.js';

const TYPES = [['', 'All types'], ['ai', 'AI'], ['non_ai', 'Non-AI'], ['work_order', 'Work order']];
const STATES = [['pending', 'To review'], ['done', 'Handled'], ['all', 'All']];

// Tenders that Claude sent, as a sheet: one crisp row each. Keep adds it as a project, Discard drops it; both can be undone.
export function TenderReview() {
  const toast = useToast();
  const { closeModal } = useUI();
  const { reloadDoc } = useLedger();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [type, setType] = useState('');
  const [show, setShow] = useState('pending');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');

  const load = useCallback(async () => { const r = await api('/api/tender-inbox'); if (r.ok) setItems(r.data.items || []); else setItems(prev => prev || []); }, []);
  useEffect(() => { load(); const id = setInterval(load, 20000); return () => clearInterval(id); }, [load]);

  const act = async (action, id, done) => {
    setBusy(id || action);
    const r = await api('/api/tender-inbox', { method: 'POST', body: { action, id } });
    setBusy('');
    if (!r.ok) { toast(r.data.error || 'Could not do that.', 'error', 6000); return; }
    setItems(r.data.items || []);
    if (action !== 'discard') reloadDoc();      // a keep / undo adds or removes a project — show it in the pipeline
    if (done) toast(done, 'success');
    if (action === 'keepAll') toast(r.data.kept + ' tender' + (r.data.kept === 1 ? '' : 's') + ' added' + (r.data.failed ? ', ' + r.data.failed + ' could not be added' : '') + '.', r.data.failed ? 'error' : 'success');
  };

  const rows = useMemo(() => (items || [])
    .filter(i => (show === 'all' || (show === 'pending' ? i.status === 'pending' : i.status !== 'pending')) && (!type || (i.tender && i.tender.category) === type) && (!q.trim() || searchText(i).includes(q.trim().toLowerCase())))
    .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || String(b.at).localeCompare(String(a.at))), [items, show, type, q]);
  const pending = (items || []).filter(i => i.status === 'pending').length;

  return (
    <Modal onClose={closeModal} maxWidth="min(1500px, 97vw)">
      <ModalHead eyebrow="GeM Tenders" title={'Review tenders from Claude' + (pending ? ' (' + pending + ')' : '')} onClose={closeModal} />
      <div className="modal-body tr-body">
        <div className="tr-bar">
          <div className="tm-tabs tr-tabs">{STATES.map(([k, l]) => <button key={k} className={'tm-tab' + (show === k ? ' on' : '')} onClick={() => setShow(k)}>{l}</button>)}</div>
          <div className="tm-tabs tr-tabs">{TYPES.map(([k, l]) => <button key={k} className={'tm-tab' + (type === k ? ' on' : '')} onClick={() => setType(k)}>{l}</button>)}</div>
          <input className="field-input tr-search" placeholder="Search bid, department, state…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search tenders" />
          <button className="btn-primary" disabled={!pending || busy === 'keepAll'} onClick={() => act('keepAll')}>Keep all {pending || ''}</button>
        </div>
        {items === null ? <div className="dl-empty">Loading…</div> : rows.length === 0 ? (
          <div className="dl-empty">{(items || []).length ? 'Nothing here with these filters.' : 'No tenders yet. In Claude say “add these tenders to ledgeop” and they will show up here.'}</div>
        ) : (
          <div className="tr-wrap">
            <table className="tr-tbl">
              <thead><tr>
                <th className="tr-act">Decision</th><th>Bid no.</th><th>Tender</th><th>Type</th><th>Department</th><th>Sector</th><th>State</th><th>Country</th>
                <th>Closing</th><th>Value</th><th>EMD</th><th>Must-haves</th><th>Benchmarks</th><th>Other terms</th><th>PDF</th>
              </tr></thead>
              <tbody>
                {rows.map(i => {
                  const t = i.tender || {};
                  const d = t.closing ? formatDueDate(t.closing) : null;
                  const must = mustHaves(t), bench = benchmarkLines(t), other = otherTerms(t), links = pdfLinks(t);
                  const pend = i.status === 'pending';
                  return (
                    <FragmentRow key={i.id}>
                      <tr className={'tr-row ' + i.status + (open === i.id ? ' open' : '')}>
                        <td className="tr-act">
                          {pend ? (<>
                            <button className="btn-primary tr-keep" disabled={busy === i.id} onClick={() => act('keep', i.id, '“' + i.name + '” added to GeM Tenders.')}><Icon name="check" /> Keep</button>
                            <button className="btn-secondary" disabled={busy === i.id} onClick={() => act('discard', i.id)}><Icon name="close" /> Discard</button>
                          </>) : (<>
                            <span className={'tr-state ' + i.status}>{i.status === 'kept' ? '✓ Added' : '✕ Discarded'}</span>
                            <button className="btn-ghost" disabled={busy === i.id} onClick={() => act('undo', i.id, i.status === 'kept' ? 'Undone — the project was taken out again.' : 'Back in the list.')}>↺ Undo</button>
                          </>)}
                          {i.exists && <div className="tr-dup" title="A project with this bid number is already in GeM Tenders — keeping it only updates that project">already a project</div>}
                        </td>
                        <td className="mono">{t.bidNo || '—'}</td>
                        <td className="tr-name"><button className="tr-link" onClick={() => setOpen(open === i.id ? '' : i.id)} aria-expanded={open === i.id}>{i.name}</button></td>
                        <td><span className={'tr-type ' + (t.category || 'none')}>{typeLabel(t)}</span></td>
                        <td>{t.department || '—'}</td><td>{t.sector || '—'}</td><td>{t.state || '—'}</td><td>{t.country || '—'}</td>
                        <td className="tr-nowrap">{t.closing || '—'}{d && <small className={'tr-due ' + d.status}>{d.text}</small>}</td>
                        <td className="tr-nowrap">{t.estimatedValue ? formatINR(t.estimatedValue) : '—'}</td>
                        <td className="tr-nowrap">{emdOf(t) || '—'}</td>
                        <td className="tr-cell">{must.length ? must.slice(0, 8).map((m, k) => <span key={k} className="tr-chip">{m}</span>) : '—'}</td>
                        <td className="tr-cell">{bench.length ? bench.slice(0, 8).map((m, k) => <div key={k}>{m}</div>) : '—'}</td>
                        <td className="tr-cell tr-small">{other.length ? other.slice(0, 6).map((m, k) => <div key={k}>• {m}</div>) : '—'}</td>
                        <td className="tr-cell">{links.length ? links.slice(0, 4).map((l, k) => <div key={k}><a className="tn-link" href={l.url} target="_blank" rel="noreferrer noopener">{l.label || 'PDF'}</a></div>) : '—'}</td>
                      </tr>
                      {open === i.id && <tr className="tr-detail"><td colSpan={15}><TenderView tender={t} /></td></tr>}
                    </FragmentRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

// <tbody> children may be grouped without an extra DOM node
function FragmentRow({ children }) { return <>{children}</>; }
