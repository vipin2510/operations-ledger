import { useState } from 'react';
import { Modal, ModalHead } from './Modal.jsx';
import { Icon } from './Icon.jsx';
import { NAV_LABELS, arrangeNav } from '../lib/nav.js';

// Put the sidebar in your own order and hide what you never use. Saved on your account, so it follows you to any device; nobody else sees it.
export function NavCustomize({ available, nav, onSave, onClose }) {
  const start = arrangeNav(available, nav);
  const [list, setList] = useState(start.all);
  const [hidden, setHidden] = useState(() => [...start.hidden]);
  const move = (i, d) => setList(l => { const j = i + d; if (j < 0 || j >= l.length) return l; const n = l.slice(); [n[i], n[j]] = [n[j], n[i]]; return n; });
  const toggle = id => setHidden(h => (h.includes(id) ? h.filter(x => x !== id) : [...h, id]));
  const [drag, setDrag] = useState(null);
  const drop = to => { if (drag == null || drag === to) return; setList(l => { const n = l.slice(); const [m] = n.splice(drag, 1); n.splice(to, 0, m); return n; }); setDrag(null); };
  return (
    <Modal onClose={onClose} maxWidth={460}>
      <ModalHead eyebrow="Only for you" title="Customise your sidebar" onClose={onClose} />
      <div className="modal-body">
        <p className="nv-hint">Drag a row (or use the arrows) to change the order. The eye hides an entry you don’t use — you can always bring it back here.</p>
        <ul className="nv-list">
          {list.map((id, i) => {
            const off = hidden.includes(id);
            return (
              <li key={id} className={'nv-row' + (off ? ' off' : '') + (drag === i ? ' drag' : '')} draggable onDragStart={() => setDrag(i)} onDragOver={e => e.preventDefault()} onDrop={() => drop(i)} onDragEnd={() => setDrag(null)}>
                <span className="nv-grip" aria-hidden="true">⋮⋮</span>
                <span className="nv-name">{NAV_LABELS[id]}</span>
                <button className="chev" aria-label={'Move ' + NAV_LABELS[id] + ' up'} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="chev" aria-label={'Move ' + NAV_LABELS[id] + ' down'} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
                {id === 'dashboard'
                  ? <span className="nv-eye" />
                  : <button className="chev" aria-pressed={off} title={off ? 'Hidden — show it' : 'Shown — hide it'} aria-label={(off ? 'Show ' : 'Hide ') + NAV_LABELS[id]} onClick={() => toggle(id)}>{off ? 'Show' : 'Hide'}</button>}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="modal-foot">
        <button className="btn-ghost" style={{ marginRight: 'auto' }} onClick={() => { onSave({ order: [], hidden: [] }); onClose(); }}>Reset to default</button>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={() => { onSave({ order: list, hidden }); onClose(); }}>Save</button>
      </div>
    </Modal>
  );
}
