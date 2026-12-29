import { useState } from 'react';
import { NAV_LABELS, arrangeNav } from '../lib/nav.js';

// Put the sidebar in your own order and hide what you never use. Saved on your account, so it follows you to any device; nobody else sees it.
// (Dashboard and Settings can't be hidden — Settings is where you bring things back.)
export function NavCustomize({ available, nav, onSave }) {
  const start = arrangeNav(available, nav);
  const [list, setList] = useState(start.all);
  const [hidden, setHidden] = useState(() => [...start.hidden]);
  const [drag, setDrag] = useState(null);
  const move = (i, d) => setList(l => { const j = i + d; if (j < 0 || j >= l.length) return l; const n = l.slice(); [n[i], n[j]] = [n[j], n[i]]; return n; });
  const toggle = id => setHidden(h => (h.includes(id) ? h.filter(x => x !== id) : [...h, id]));
  const drop = to => { if (drag == null || drag === to) return; setList(l => { const n = l.slice(); const [m] = n.splice(drag, 1); n.splice(to, 0, m); return n; }); setDrag(null); };
  const same = JSON.stringify([list, hidden]) === JSON.stringify([start.all, [...start.hidden]]);
  return (
    <div className="tm-card nv-card">
      <p className="nv-hint">Only for you — nobody else sees your order. Drag a row (or use the arrows) to change it. Hide an entry you don’t use; you can always bring it back here.</p>
      <ul className="nv-list">
        {list.map((id, i) => {
          const off = hidden.includes(id);
          const fixed = id === 'dashboard' || id === 'settings';
          return (
            <li key={id} className={'nv-row' + (off ? ' off' : '') + (drag === i ? ' drag' : '')} draggable onDragStart={() => setDrag(i)} onDragOver={e => e.preventDefault()} onDrop={() => drop(i)} onDragEnd={() => setDrag(null)}>
              <span className="nv-grip" aria-hidden="true">⋮⋮</span>
              <span className="nv-name">{NAV_LABELS[id]}</span>
              <button className="chev" aria-label={'Move ' + NAV_LABELS[id] + ' up'} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="chev" aria-label={'Move ' + NAV_LABELS[id] + ' down'} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
              {fixed
                ? <span className="nv-eye" />
                : <button className="chev" aria-pressed={off} title={off ? 'Hidden — show it' : 'Shown — hide it'} aria-label={(off ? 'Show ' : 'Hide ') + NAV_LABELS[id]} onClick={() => toggle(id)}>{off ? 'Show' : 'Hide'}</button>}
            </li>
          );
        })}
      </ul>
      <div className="nv-foot">
        <button className="btn-ghost" onClick={() => { onSave({ order: [], hidden: [] }); setList(arrangeNav(available, null).all); setHidden([]); }}>Reset to default</button>
        <button className="btn-primary" disabled={same} onClick={() => onSave({ order: list, hidden })}>Save sidebar</button>
      </div>
    </div>
  );
}
