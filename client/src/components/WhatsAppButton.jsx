import { useEffect, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { personByName } from '../lib/model.js';
import { IconDot } from './Icon.jsx';

// A WhatsApp "follow up" button — a real https://wa.me/<number>?text=<message> link, message already filled in. One person → opens the chat with the message ready. Several → a small list to pick who.
// `names`: who it can go to; `message(name)`: the text to start the chat with. People without a saved number are marked
// (picking one takes you to People to add it).
export function WhatsAppButton({ names, message, className = 'chev', title = 'Follow up on WhatsApp', stop = false, label = '' }) {
  const { doc, whatsappTo, me } = useLedger();
  const [menu, setMenu] = useState(null);       // { top, left } of the open list
  const btn = useRef(null);
  const list = [...new Map((names || []).filter(Boolean).map(n => [String(n).trim().toLowerCase(), String(n).trim()])).values()]
    .filter(n => !(me && me.name && n.toLowerCase() === me.name.toLowerCase()));      // you do not follow up with yourself

  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', close); window.addEventListener('scroll', close, true); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('scroll', close, true); document.removeEventListener('keydown', onKey); };
  }, [menu]);

  if (!list.length) return null;
  // the wa.me link for someone with a saved number ('' when there is none — then the click takes you to People to add it)
  const linkOf = n => { const ph = String((personByName(doc.people, n) || {}).phone || '').replace(/[^\d]/g, ''); return ph ? 'https://wa.me/' + ph + '?text=' + encodeURIComponent(message(n)) : ''; };
  const go = n => { setMenu(null); whatsappTo(n, message(n)); };
  const click = e => {
    if (stop) e.stopPropagation();
    if (list.length === 1) { go(list[0]); return; }
    const r = btn.current.getBoundingClientRect();
    setMenu(m => (m ? null : { top: r.bottom + 4, left: Math.max(8, Math.min(r.right - 220, window.innerWidth - 228)) }));
  };
  const inner = <><IconDot name="whatsapp" size={15} color="#25D366" />{label && <span className="wa-lbl">{label}</span>}</>;
  const single = list.length === 1 ? linkOf(list[0]) : '';
  return (
    <>
      {single
        ? <a className={className + ' wa-btn'} href={single} target="_blank" rel="noopener noreferrer" title={title + ' — ' + list[0]} aria-label={title + ' — ' + list[0]} onClick={e => { if (stop) e.stopPropagation(); }}>{inner}</a>
        : <button ref={btn} type="button" className={className + ' wa-btn'} title={list.length === 1 ? title + ' — ' + list[0] : title} aria-label={title} aria-haspopup={list.length > 1 ? 'menu' : undefined} onClick={click}>{inner}</button>}
      {menu && (
        <ul className="wa-menu" role="menu" style={{ top: menu.top, left: menu.left }} onMouseDown={e => e.stopPropagation()}>
          <li className="wa-menu-head">Follow up with…</li>
          {list.map(n => {
            const has = !!(personByName(doc.people, n) || {}).phone;
            return <li key={n} role="none">{has
              ? <a role="menuitem" className="wa-item" href={linkOf(n)} target="_blank" rel="noopener noreferrer" onClick={e => { if (stop) e.stopPropagation(); setMenu(null); }}>{n}</a>
              : <button type="button" role="menuitem" onClick={e => { if (stop) e.stopPropagation(); go(n); }}>{n}<small>no number</small></button>}</li>;
          })}
        </ul>
      )}
    </>
  );
}
