import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';

// Small ⓘ button; clicking it toggles a help card. Click again, click elsewhere, or press Esc to close.
export function InfoTip({ children, label = 'Help' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <span className="infotip" ref={ref}>
      <button type="button" className={'infotip-btn' + (open ? ' open' : '')} aria-label={label} aria-expanded={open} title={label}
        onClick={() => setOpen(o => !o)}><Icon name="info" /></button>
      {open && <div className="infotip-card" role="note">{children}</div>}
    </span>
  );
}
