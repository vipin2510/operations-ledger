import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Modal, ModalHead, useAutoFocus, enterToSave } from '../components/Modal.jsx';
import { newId } from '../lib/format.js';
import { normalizePerson } from '../lib/model.js';
import { PhoneField, tenDigits, toPhone, isForeign } from '../components/PhoneField.jsx';

export function PersonModal({ editId }) {
  const { doc, commit } = useLedger();
  const { closeModal } = useUI();
  const toast = useToast();
  const p = editId ? doc.people.find(x => x.id === editId) : null;
  const ref = useAutoFocus();
  const foreign = isForeign(p && p.phone);            // an old number that is not an Indian mobile stays as plain text
  const [f, setF] = useState({ name: p?.name || '', phone: foreign ? (p?.phone || '') : tenDigits(p?.phone), role: p?.role || '', email: p?.email || '', note: p?.note || '' });
  const set = k => e => setF(s => ({ ...s, [k]: e.target.value }));

  const save = () => {
    const name = f.name.trim();
    if (!name) { toast('Name is required.'); return; }
    if (doc.people.find(x => x.name.toLowerCase() === name.toLowerCase() && (!p || x.id !== p.id))) {
      toast('A person named "' + name + '" already exists.'); return;
    }
    const phone = foreign ? f.phone.replace(/[^\d+]/g, '') : toPhone(f.phone);
    if (phone === null) { toast('Enter all 10 digits of the mobile number, or leave it empty.'); return; }
    const data = { name, phone, email: f.email.trim(), role: f.role.trim(), note: f.note.trim() };
    if (p) commit(d => { Object.assign(d.people.find(x => x.id === p.id), data); });
    else { const np = normalizePerson({ id: newId(), ...data }); commit(d => { d.people.push(np); }); }
    closeModal();
    toast(p ? 'Profile saved.' : 'Person added.', 'success');
  };

  return (
    <Modal onClose={closeModal}>
      <ModalHead eyebrow={p ? 'Edit person' : 'New person'} title={p ? 'Edit Profile' : 'Add Person'} onClose={closeModal} />
      <div className="modal-body" onKeyDown={enterToSave(save)}>
        <div><label className="field-label" htmlFor="pp_name">Name *</label><input ref={ref} className="field-input" id="pp_name" value={f.name} maxLength={120} placeholder="e.g. Aman ji" onChange={set('name')} /></div>
        <div className="field-row">
          <div>
            <label className="field-label" htmlFor="pp_phone">WhatsApp number</label>
            {foreign
              ? <input className="field-input mono" id="pp_phone" type="tel" value={f.phone} maxLength={20} onChange={set('phone')} />
              : <PhoneField id="pp_phone" label="WhatsApp number" value={f.phone} onChange={v => setF(s => ({ ...s, phone: v }))} />}
          </div>
          <div><label className="field-label" htmlFor="pp_role">Role</label><input className="field-input" id="pp_role" value={f.role} maxLength={120} placeholder="e.g. Printing vendor" onChange={set('role')} /></div>
        </div>
        <div><label className="field-label" htmlFor="pp_email">Email</label><input className="field-input" id="pp_email" type="email" value={f.email} maxLength={200} placeholder="name@example.com" onChange={set('email')} /></div>
        <div><label className="field-label" htmlFor="pp_note">Notes</label><textarea className="field-textarea" id="pp_note" maxLength={2000} value={f.note} placeholder="How you know them, what they handle…" onChange={set('note')} /></div>
      </div>
      <div className="modal-foot">
        <button className="btn-ghost" onClick={closeModal}>Cancel</button>
        <button className="btn-primary" onClick={save}>{p ? 'Save' : 'Add'}</button>
      </div>
    </Modal>
  );
}
