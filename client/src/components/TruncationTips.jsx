import { useEffect } from 'react';

// No big native browser tooltips: any `title` is stripped the moment the pointer or keyboard reaches the element (it moves to aria-label so
// screen readers keep the name). The one exception we want is text cut short with "…": hovering it shows its whole text in a small, light tip.
export function TruncationTips() {
  useEffect(() => {
    let tip = null, cur = null;
    const hide = () => { if (tip) tip.style.display = 'none'; cur = null; };
    const strip = el => {
      for (let i = 0; el && i < 6 && el !== document.body; i++, el = el.parentElement) {
        if (el.hasAttribute && el.hasAttribute('title')) {
          const t = el.getAttribute('title');
          if (t && !el.hasAttribute('aria-label') && !(el.textContent || '').trim()) el.setAttribute('aria-label', t);
          el.removeAttribute('title');
        }
      }
    };
    const show = (el, text, x, y) => {
      if (!tip) { tip = document.createElement('div'); tip.className = 'cut-tip'; document.body.appendChild(tip); }
      tip.textContent = text; tip.style.display = 'block';
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.max(8, Math.min(x + 12, window.innerWidth - w - 8)) + 'px';
      tip.style.top = (y + 18 + h > window.innerHeight ? Math.max(8, y - h - 10) : y + 18) + 'px';
      cur = el;
    };
    const onOver = e => {
      const start = e.target instanceof Element ? e.target : null;
      strip(start);
      let el = start;
      for (let i = 0; el && i < 4 && el !== document.body; i++, el = el.parentElement) {
        if (el.classList && el.classList.contains('cut-tip')) return;
        const cut = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
        if (!cut) continue;
        const cs = getComputedStyle(el);
        if (cs.overflow === 'visible' && cs.overflowX === 'visible') continue;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) continue;
        const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (cur !== el) show(el, text, e.clientX, e.clientY);
        return;
      }
      hide();
    };
    const onMove = e => { if (cur && tip && tip.style.display === 'block') { tip.style.left = Math.max(8, Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8)) + 'px'; } };
    const onFocus = e => strip(e.target instanceof Element ? e.target : null);
    document.addEventListener('mouseover', onOver, { passive: true });
    document.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('focusin', onFocus);
    document.addEventListener('mouseleave', hide);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('mousedown', hide, true);
    return () => {
      document.removeEventListener('mouseover', onOver); document.removeEventListener('mousemove', onMove);
      document.removeEventListener('focusin', onFocus); document.removeEventListener('mouseleave', hide);
      document.removeEventListener('scroll', hide, true); document.removeEventListener('mousedown', hide, true);
      if (tip) tip.remove();
    };
  }, []);
  return null;
}
