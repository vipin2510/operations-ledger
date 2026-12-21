import { useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Modal, ModalHead, useAutoFocus } from '../components/Modal.jsx';
import { api } from '../lib/api.js';
import { formatINR, newId, today } from '../lib/format.js';
import { isPipeline, normalizeProject } from '../lib/model.js';
import { Select } from '../components/Select.jsx';

// Paste freeform notes → AI extracts distinct projects → review → bulk add.
export function NotesModal() {
  const { doc, commit, view } = useLedger();
  const { setNotesOpen } = useUI();
  const toast = useToast();
  const close = () => setNotesOpen(false);
  const keys = Object.keys(doc.pipelines);
  const [pipeline, setPipeline] = useState(isPipeline(doc.pipelines, view) ? view : keys[0]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState([]);      // extracted projects
  const [picked, setPicked] = useState(new Set());
  const fileRef = useRef(null);
  const taRef = useAutoFocus();

  const readFile = e => {
    const file = e.target.files[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => setText(String(rd.result || ''));
    rd.onerror = () => toast('Could not read that file.', 'error');
    rd.readAsText(file);
    e.target.value = '';
  };

  const extract = async () => {
    const t = text.trim();
    if (!t) { toast('Paste or upload some notes first.'); return; }
    setBusy(true);
    try {
      const r = await api('/api/voice', { method: 'POST', body: { mode: 'notes', text: t, pipeline, context: { today: today() } } });
      if (!r.ok) throw new Error(r.data.error || ('Service error (' + r.status + ').'));
      const list = Array.isArray(r.data.projects) ? r.data.projects : [];
      setFound(list);
      setPicked(new Set(list.map((_, i) => i)));
      if (!list.length) toast('No projects found in those notes.', null, 5000);
    } catch (e) { toast(e.message, 'error', 7000); }
    finally { setBusy(false); }
  };

  const addSelected = () => {
    const chosen = found.filter((_, i) => picked.has(i));
    if (!chosen.length) { toast('Select at least one project.'); return; }
    const made = chosen.map(p => normalizeProject({
      id: newId(), pipeline: isPipeline(doc.pipelines, p.pipeline) ? p.pipeline : pipeline,
      stages: {}, createdAt: today(), updatedAt: today(),
      name: p.name, client: p.client || '', firm: p.firm || '', value: Number(p.value) || 0,
      contact: p.contact || '', assignee: p.assignee || '', nextStep: p.nextStep || '',
      nextDue: p.nextDue || '', notes: p.notes || '',
    }, doc.pipelines)).filter(Boolean);
    commit(d => { d.projects.push(...made); });
    close();
    toast('Added ' + made.length + ' project' + (made.length === 1 ? '' : 's') + '.', 'success', 5000);
  };

  const toggle = i => setPicked(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <Modal onClose={close}>
      <ModalHead eyebrow="Import from notes" title="Notes → Projects" onClose={close} />
      <div className="modal-body">
        <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5 }}>Paste dictated notes (e.g. from Wispr Flow), meeting notes, or a list of ideas — Hindi or English. Claude pulls out the individual projects for you to review before adding.</div>
        <div className="field-row" style={{ gridTemplateColumns: '1fr auto', alignItems: 'end' }}>
          <div>
            <label className="field-label" htmlFor="notesPipeline">Default pipeline</label>
            <Select className="field-select" id="notesPipeline" value={pipeline} onChange={e => setPipeline(e.target.value)}>
              {keys.map(k => <option key={k} value={k}>{doc.pipelines[k].label}</option>)}
            </Select>
          </div>
          <div>
            <input ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" style={{ display: 'none' }} onChange={readFile} />
            <button className="btn-secondary" type="button" onClick={() => fileRef.current?.click()}>Upload .txt / .md</button>
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="notesText">Notes</label>
          <textarea ref={taRef} className="field-textarea" id="notesText" style={{ minHeight: 140 }} value={text} placeholder="Paste or dictate your notes here…" onChange={e => setText(e.target.value)} />
        </div>
        {found.length > 0 && (
          <div>
            <div className="field-label">Found projects <span style={{ color: 'var(--ink-4)' }}>({found.length})</span></div>
            <div className="notes-preview">
              {found.map((p, i) => {
                const pk = isPipeline(doc.pipelines, p.pipeline) ? p.pipeline : pipeline;
                const meta = [p.client, p.value ? formatINR(p.value) : '', p.assignee].filter(Boolean).join(' · ');
                return (
                  <label className="note-item" key={i}>
                    <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} />
                    <span className="note-item-body">
                      <span className="note-item-name">{p.name || 'Untitled'}</span>
                      {meta && <span className="note-item-meta">{meta}</span>}
                    </span>
                    <span className="note-item-pill">{doc.pipelines[pk].label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <div className="modal-foot">
        <button className="btn-ghost" onClick={close}>Close</button>
        <button className="btn-secondary" disabled={busy} onClick={extract}>{busy ? 'Extracting…' : 'Extract projects'}</button>
        {found.length > 0 && <button className="btn-primary" onClick={addSelected}>Add selected</button>}
      </div>
    </Modal>
  );
}
