import { useEffect } from 'react';

// Wherever the app cuts a text short with "…", hovering it shows the whole text. One listener for the whole app: when the pointer
// is over an element whose text does not fit (width or height), its full text becomes the tooltip.
export function TruncationTips() {
  useEffect(() => {
    const onOver = e => {
      let el = e.target instanceof Element ? e.target : null;
      for (let i = 0; el && i < 4 && el !== document.body; i++, el = el.parentElement) {
        if (el.hasAttribute('title') && !el.hasAttribute('data-autotip')) return;        // it already has its own tooltip
        const cut = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
        if (!cut) continue;
        const cs = getComputedStyle(el);
        if (cs.overflow === 'visible' && cs.overflowX === 'visible') continue;
        const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (el.getAttribute('title') !== text) el.setAttribute('title', text);
        el.setAttribute('data-autotip', '1');
        return;
      }
    };
    document.addEventListener('mouseover', onOver, { passive: true });
    return () => document.removeEventListener('mouseover', onOver);
  }, []);
  return null;
}
