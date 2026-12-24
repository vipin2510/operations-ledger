import { useEffect, useMemo, useRef, useState } from 'react';

// Multi-select name picker: type to see matching people, click (or Enter) to add, repeat.
// Selected names show as removable chips. Typing a name that isn't in the list offers to add it as new.
// `strict`: only names from `options` can be added (no "add as new") — used where work is assigned to organisation members.
export function PeoplePicker({ value, onChange, options, placeholder = 'Type a name…', id, strict = false }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const wrap = useRef(null);
  const input = useRef(null);

  const query = q.trim().toLowerCase();
  const chosen = useMemo(() => new Set(value.map(v => v.toLowerCase())), [value]);
  const matches = useMemo(() => {
    const seen = new Set();
    const list = options.filter(n => {
      const k = n.toLowerCase();
      if (!n || chosen.has(k) || seen.has(k)) return false;
      seen.add(k);
      return !query || k.includes(query);
    });
    // names that start with what you typed first
    return list.sort((a, b) => Number(b.toLowerCase().startsWith(query)) - Number(a.toLowerCase().startsWith(query))).slice(0, 8);
  }, [options, chosen, query]);
  const canAddNew = !strict && !!query && !chosen.has(query) && !options.some(n => n.toLowerCase() === query);
  const rows = canAddNew ? [...matches, { fresh: q.trim() }] : matches;

  useEffect(() => { setHi(0); }, [query]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = e => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const add = name => {
    const n = String(name || '').trim();
    if (!n || chosen.has(n.toLowerCase())) return;
    onChange([...value, n]);
    setQ(''); setHi(0); setOpen(true);
    input.current && input.current.focus();
  };
  const remove = name => onChange(value.filter(v => v !== name));

  const onKeyDown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, Math.max(rows.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.stopPropagation(); if (open && rows[hi]) { e.preventDefault(); const r = rows[hi]; add(typeof r === 'string' ? r : r.fresh); } else if (query) { e.preventDefault(); if (!strict) add(q); } }
    else if (e.key === 'Escape') { if (open) { e.stopPropagation(); setOpen(false); } }
    else if (e.key === 'Backspace' && !q && value.length) remove(value[value.length - 1]);
  };

  return (
    <div className="pp" ref={wrap}>
      <div className="pp-box" onClick={() => input.current && input.current.focus()}>
        {value.map(n => (
          <span className="pp-chip" key={n}>{n}<button type="button" aria-label={'Remove ' + n} onClick={e => { e.stopPropagation(); remove(n); }}>×</button></span>
        ))}
        <input ref={input} id={id} className="pp-input" value={q} placeholder={value.length ? 'Add another…' : placeholder} autoComplete="off"
          role="combobox" aria-expanded={open} aria-autocomplete="list"
          onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
      </div>
      {open && strict && query && !rows.length && <div className="pp-none">No one in your organisation matches “{q.trim()}”.</div>}
      {open && rows.length > 0 && (
        <ul className="pp-list" role="listbox">
          {rows.map((r, i) => (
            <li key={typeof r === 'string' ? r : '+new'} role="option" aria-selected={i === hi} className={'pp-opt' + (i === hi ? ' hi' : '')}
              onMouseEnter={() => setHi(i)} onMouseDown={e => { e.preventDefault(); add(typeof r === 'string' ? r : r.fresh); }}>
              {typeof r === 'string' ? r : <>Add “<strong>{r.fresh}</strong>” as new</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
