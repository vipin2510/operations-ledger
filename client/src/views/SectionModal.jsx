import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Modal, ModalHead } from '../components/Modal.jsx';
import { Icon } from '../components/Icon.jsx';
import { slugify } from '../lib/format.js';
import { STAGE_TEMPLATES, DEFAULT_SECTION_KEYS } from '../lib/model.js';
import { Select } from '../components/Select.jsx';

// Create a section, or rename / re-stage / delete one.
export function SectionModal({ editKey }) {
  const { doc, commit, setView } = useLedger();
  const { closeModal } = useUI();
  const toast = useToast();
  const dialog = useDialog();
  const existing = editKey && doc.pipelines[editKey] ? editKey : null;
  const [name, setName] = useState(existing ? doc.pipelines[existing].label : '');
  const [stages, setStages] = useState((existing ? doc.pipelines[existing].stages : STAGE_TEMPLATES.generic).map(s => ({ ...s })));
  const isDefault = DEFAULT_SECTION_KEYS.includes(existing);
  const projCount = existing ? doc.projects.filter(p => p.pipeline === existing).length : 0;

  const rename = (i, label) => setStages(l => l.map((s, j) => (j === i ? { ...s, label } : s)));

  const del = async () => {
    if (projCount > 0) { toast('Move or delete its ' + projCount + ' project(s) first.', 'error', 6000); return; }
    if (!await dialog.confirm({ title: 'Delete this section?', message: '"' + doc.pipelines[existing].label + '" will be removed.', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { delete d.pipelines[existing]; delete d.targets[existing]; });
    closeModal();
  };

  const save = () => {
    const nm = name.trim();
    if (!nm) { toast('Give the section a name.'); return; }
    const used = new Set();
    const clean = stages.map((st, i) => {
      const label = String(st.label || '').trim() || ('Stage ' + (i + 1));
      let id = (st.id && /^[a-z0-9_]+$/i.test(st.id)) ? st.id : (slugify(label) || 'st_' + i);
      while (used.has(id)) id = id + '_' + i;
      used.add(id);
      return { id, label, full: label };
    });
    if (!clean.length) { toast('Add at least one stage.'); return; }
    let key = existing;
    if (!key) {
      key = slugify(nm) || ('sec_' + Math.random().toString(36).slice(2, 6));
      const base = key; let n = 2;
      while (doc.pipelines[key]) key = base + '_' + (n++);
    }
    commit(d => {
      d.pipelines[key] = {
        label: nm,
        icon: existing ? d.pipelines[key].icon : 'building',
        stages: clean,
        examples: existing ? (d.pipelines[key].examples || []) : [],
      };
    });
    setView(key);
    closeModal();
    toast(existing ? 'Section updated.' : 'Section "' + nm + '" created.', 'success');
  };

  return (
    <Modal onClose={closeModal}>
      <ModalHead eyebrow={existing ? 'Edit section' : 'New section'} title={existing ? doc.pipelines[existing].label : 'Add a section'} onClose={closeModal} />
      <div className="modal-body">
        <div>
          <label className="field-label" htmlFor="sec_name">Section name</label>
          <input className="field-input" id="sec_name" autoFocus value={name} placeholder="e.g. Hardware Supply" maxLength={40} onChange={e => setName(e.target.value)} />
        </div>
        {!existing && (
          <div>
            <label className="field-label" htmlFor="sec_tpl">Stage template</label>
            <Select className="field-select" id="sec_tpl" defaultValue="generic" onChange={e => setStages(STAGE_TEMPLATES[e.target.value].map(x => ({ ...x })))}>
              {Object.keys(STAGE_TEMPLATES).map(t => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
            </Select>
          </div>
        )}
        <div>
          <div className="label-row">
            <label className="field-label">Stages ({stages.length})</label>
            <button className="btn-secondary" type="button" style={{ padding: '4px 10px' }}
              onClick={() => setStages(l => [...l, { id: 'st_' + l.length + '_' + Math.random().toString(36).slice(2, 5), label: 'New Stage', full: 'New Stage' }])}>
              <Icon name="plus" /> Stage
            </button>
          </div>
          <div className="stages-edit">
            {stages.map((st, i) => (
              <div className="stage-edit-row" key={st.id}>
                <input className="field-input" value={st.label} placeholder="Stage name" maxLength={24} onChange={e => rename(i, e.target.value)} />
                <button className="mic-btn" type="button" title="Remove" onClick={() => setStages(l => l.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="modal-foot">
        {existing && !isDefault && <button className="btn-danger" style={{ marginRight: 'auto' }} onClick={del}><Icon name="trash" /> Delete</button>}
        <button className="btn-ghost" onClick={closeModal}>Cancel</button>
        <button className="btn-primary" onClick={save}>{existing ? 'Save' : 'Create'}</button>
      </div>
    </Modal>
  );
}
