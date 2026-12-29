import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Themed dropdown that replaces the browser's <select>. Use it exactly like one:
//   <Select value={x} onChange={e => set(e.target.value)}><option value="a">A</option>…</Select>
// (also supports defaultValue, disabled, id and aria-label). The list is drawn in a portal so modals can't clip it.
function collect(children, out = [], group = '') {
  Children.forEach(children, c => {
    if (!isValidElement(c)) return;
    if (c.type === Fragment) collect(c.props.children, out, group);
    else if (c.type === 'optgroup') collect(c.props.children, out, String(c.props.label || ''));
    else if (c.type === 'option') {
      const label = Children.toArray(c.props.children).join('');
      out.push({ value: c.props.value !== undefined ? String(c.props.value) : label, label, disabled: !!c.props.disabled, group });
    }
  });
  return out;
}

export function Select({ value, defaultValue, onChange, children, className = '', id, disabled, 'aria-label': ariaLabel, placeholder = 'Select…' }) {
  const options = useMemo(() => collect(children), [children]);
  const [inner, setInner] = useState(defaultValue !== undefined ? String(defaultValue) : (options[0] ? options[0].value : ''));
  const current = value !== undefined ? String(value) : inner;
  const selected = options.find(o => o.value === current);

  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);
  const uid = useId();

  const place = useCallback(() => {
    if (!btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const room = window.innerHeight - r.bottom;
    const h = Math.min(260, options.length * 36 + 10);
    const up = room < h + 12 && r.top > room;
    setPos({ left: r.left, width: r.width, top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined, maxH: Math.max(120, (up ? r.top : room) - 16) });
  }, [options.length]);

  const openList = () => {
    if (disabled) return;
    place();
    setHi(Math.max(0, options.findIndex(o => o.value === current)));
    setOpen(true);
  };
  const choose = o => {
    if (!o || o.disabled) return;
    setInner(o.value);
    setOpen(false);
    if (onChange) onChange({ target: { value: o.value, id }, currentTarget: { value: o.value } });
    btn.current && btn.current.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const away = e => { if (!btn.current?.contains(e.target) && !list.current?.contains(e.target)) setOpen(false); };
    const close = e => { if (!list.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true); };
  }, [open]);

  useEffect(() => {      // keep the highlighted row in view
    if (open && list.current) { const el = list.current.children[hi]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
  }, [open, hi]);

  const onKeyDown = e => {
    if (e.key === 'Enter') e.stopPropagation();        // Enter belongs to the dropdown — never also submits the form around it
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    const step = d => { let i = hi; for (let n = 0; n < options.length; n++) { i = (i + d + options.length) % options.length; if (!options[i].disabled) break; } setHi(i); };
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setHi(0); }
    else if (e.key === 'End') { e.preventDefault(); setHi(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[hi]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) {                      // type-ahead
      const k = e.key.toLowerCase();
      const i = options.findIndex((o, n) => n > hi && o.label.toLowerCase().startsWith(k));
      const j = i >= 0 ? i : options.findIndex(o => o.label.toLowerCase().startsWith(k));
      if (j >= 0) setHi(j);
    }
  };

  return (
    <>
      <button ref={btn} type="button" id={id} disabled={disabled} className={'sel ' + className + (open ? ' open' : '')}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={uid} aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKeyDown}>
        <span className={'sel-text' + (selected ? '' : ' ph')}>{selected ? selected.label : placeholder}</span>
        <svg className="sel-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
      </button>
      {open && pos && createPortal(
        <ul ref={list} id={uid} role="listbox" className="sel-list" style={{ left: pos.left, width: Math.max(pos.width, 160), top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}>
          {options.map((o, i) => (
            <Fragment key={o.value + ':' + i}>
            {o.group && (i === 0 || options[i - 1].group !== o.group) && <li role="presentation" className="sel-group">{o.group}</li>}
            <li role="option" aria-selected={o.value === current} aria-disabled={o.disabled || undefined}
              className={'sel-opt' + (i === hi ? ' hi' : '') + (o.value === current ? ' on' : '') + (o.disabled ? ' off' : '')}
              onMouseEnter={() => setHi(i)} onMouseDown={e => { e.preventDefault(); choose(o); }}>
              <span>{o.label}</span>
              {o.value === current && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>}
            </li>
            </Fragment>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}
