import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { today } from '../lib/format.js';
import { OEM_STATUS, cleanOem } from '../../../shared/oem.js';

const BLANK = { name: '', product: '', contact: '', phone: '', email: '', status: 'to_find', quote: '', notes: '' };

// One spreadsheet cell: type, then leave the cell (Tab / Enter / click away) to save. Esc puts the old value back.
function Cell({ value, onSave, disabled, ...rest }) {
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => { setV(value == null ? '' : String(value)); }, [value]);
  return <input className="sh-in" value={v} disabled={disabled} {...rest}
    onChange={e => setV(e.target.value)}
    onBlur={() => { if (v !== (value == null ? '' : String(value))) onSave(v); }}
    onKeyDown={e => {
      if (e.key === 'Enter') e.currentTarget.blur();
      if (e.key === 'Escape') { e.preventDefault(); setV(value == null ? '' : String(value)); e.currentTarget.blur(); }
    }} />;
}

// The OEMs tab of a project, as a spreadsheet: one row per OEM, type straight into the cells. The last row is empty — fill it to add the next OEM.
export function OemTab({ project: p, canEdit }) {
  const { commit } = useLedger();
  const toast = useToast();
  const dialog = useDialog();
  const [draft, setDraft] = useState(BLANK);
  const list = p.oems || [];
  const ask = ((p.tender && p.tender.brief && p.tender.brief.eligibility && p.tender.brief.eligibility.oem) || []).filter(x => x && (x.requirement || x.criterion));
  const edit = (id, patch) => commit(d => {
    const q = d.projects.find(x => x.id === p.id); const o = q && (q.oems || []).find(x => x.id === id);
    if (!o) return;
    const n = cleanOem({ ...o, ...patch, id: o.id, updatedAt: today() });
    if (n) { q.oems[q.oems.indexOf(o)] = n; q.updatedAt = today(); }
  });
  const addDraft = next => {
    const o = cleanOem({ ...next, updatedAt: today() });
    if (!o) { setDraft(next); return; }                          // wait for a name
    commit(d => { const q = d.projects.find(x => x.id === p.id); if (!q) return; q.oems = [...(q.oems || []), o]; q.updatedAt = today(); });
    setDraft(BLANK); toast('OEM added.', 'success');
  };
  const remove = async o => {
    if (!await dialog.confirm({ title: 'Remove this OEM?', message: '“' + o.name + '” will be removed from this project.', confirmLabel: 'Remove', danger: true })) return;
    commit(d => { const q = d.projects.find(x => x.id === p.id); if (q) q.oems = (q.oems || []).filter(x => x.id !== o.id); });
  };
  const COLS = [['name', 'OEM / manufacturer', 'sh-name'], ['product', 'Item / product', 'sh-prod'], ['contact', 'Contact person', 'sh-con'], ['phone', 'Phone', 'sh-ph'], ['email', 'Email', 'sh-em']];
  return (
    <>
      {ask.length > 0 && (
        <div className="oem-ask">
          <div className="detail-label" style={{ color: 'var(--copper)' }}>What the tender asks of the OEM</div>
          <ul className="tr-ul tick">{ask.slice(0, 8).map((x, i) => <li key={i}>{x.criterion ? <b>{x.criterion}: </b> : null}{x.requirement}</li>)}</ul>
        </div>
      )}
      <div className="sh-wrap">
        <table className="sh">
          <thead>
            <tr><th className="sh-no">#</th>{COLS.map(([k, l, c]) => <th key={k} className={c}>{l}</th>)}<th className="sh-st">Status</th><th className="sh-q">Quote ₹</th><th className="sh-nt">Notes — where to get it, terms</th><th className="sh-x" /></tr>
          </thead>
          <tbody>
            {list.map((o, i) => (
              <tr key={o.id}>
                <td className="sh-no">{i + 1}</td>
                {COLS.map(([k, l, c]) => <td key={k} className={c}><Cell value={o[k]} disabled={!canEdit} aria-label={l + ' of ' + o.name} onSave={v => edit(o.id, { [k]: v })} /></td>)}
                <td className="sh-st"><select className={'sh-sel s-' + o.status} value={o.status} disabled={!canEdit} aria-label={'Status of ' + o.name} onChange={e => edit(o.id, { status: e.target.value })}>{OEM_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                <td className="sh-q"><Cell value={o.quote > 0 ? o.quote : ''} inputMode="numeric" disabled={!canEdit} aria-label={'Quote of ' + o.name} onSave={v => edit(o.id, { quote: v })} /></td>
                <td className="sh-nt"><Cell value={o.notes} disabled={!canEdit} aria-label={'Notes of ' + o.name} onSave={v => edit(o.id, { notes: v })} /></td>
                <td className="sh-x">{canEdit && <button className="chev" aria-label={'Remove ' + o.name} onClick={() => remove(o)}><Icon name="trash" /></button>}</td>
              </tr>
            ))}
            {canEdit && (
              <tr className="sh-new">
                <td className="sh-no">{list.length + 1}</td>
                {COLS.map(([k, l, c]) => <td key={k} className={c}><DraftCell value={draft[k]} placeholder={k === 'name' ? 'Type a name to add…' : ''} aria-label={'New OEM ' + l} onSet={v => addDraft({ ...draft, [k]: v })} /></td>)}
                <td className="sh-st"><select className={'sh-sel s-' + draft.status} value={draft.status} aria-label="New OEM status" onChange={e => addDraft({ ...draft, status: e.target.value })}>{OEM_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                <td className="sh-q"><DraftCell value={draft.quote} inputMode="numeric" aria-label="New OEM quote" onSet={v => addDraft({ ...draft, quote: v })} /></td>
                <td className="sh-nt"><DraftCell value={draft.notes} aria-label="New OEM notes" onSet={v => addDraft({ ...draft, notes: v })} /></td>
                <td className="sh-x" />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!list.length && !canEdit && <div style={{ fontSize: 12, color: 'var(--ink-4)', padding: '4px 0' }}>No OEM yet.</div>}
      {canEdit && <div className="sh-hint">Type in any cell and press Tab / Enter to save. Fill the last row to add another OEM. In your Claude chat you can also say “find the OEMs this tender needs for [project name] and add them to ledgeop”.</div>}
    </>
  );
}

// A cell in the empty last row: keeps what you type until you leave it, then hands it over (the row is created once it has a name).
function DraftCell({ value, onSet, ...rest }) {
  const [v, setV] = useState(value || '');
  useEffect(() => { setV(value || ''); }, [value]);
  return <input className="sh-in" value={v} {...rest} onChange={e => setV(e.target.value)} onBlur={() => { if (v !== (value || '')) onSet(v); }}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.preventDefault(); setV(value || ''); e.currentTarget.blur(); } }} />;
}
