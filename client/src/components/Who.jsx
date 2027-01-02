import { useState } from 'react';
import { createPortal } from 'react-dom';
import { asMeList } from '../lib/format.js';

// The "+3" of an assignee list: hover it (or focus it) and a small card lists everyone on the task. This is the only hover text in the app;
// it sits above the page (fixed position), so a cut-off parent never hides it.
export function More({ names, className = 'who-more', children }) {
  const [at, setAt] = useState(null);
  const show = e => { const r = e.currentTarget.getBoundingClientRect(); setAt({ x: r.left + r.width / 2, y: r.top, below: r.top < 120 + names.length * 18, bottom: r.bottom }); };
  return (
    <span className={className} tabIndex={0} onMouseEnter={show} onFocus={show} onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)}>
      {children}
      {at && createPortal(
        <div className="who-card" role="tooltip" style={{ left: at.x, top: at.below ? at.bottom + 6 : at.y - 6, transform: at.below ? 'translateX(-50%)' : 'translate(-50%, -100%)' }}>
          {names.map((n, i) => <div key={i}>{n}</div>)}
        </div>, document.body)}
    </span>
  );
}

// "Rakesh +3": one name, and the rest behind a hover.
export function Who({ names, me, empty = 'Unassigned' }) {
  const l = asMeList(names, me);
  if (!l.length) return empty;
  return <>{l[0]}{l.length > 1 && <More names={l}> +{l.length - 1}</More>}</>;
}
