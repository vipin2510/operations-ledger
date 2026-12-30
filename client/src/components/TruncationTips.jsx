import { useEffect } from 'react';

// No tooltips of any kind. Every `title` attribute is removed from the page the moment it appears (and stays removed); for icon-only
// controls it becomes an aria-label so screen readers still get a name. No custom tip, no hover text.
export function TruncationTips() {
  useEffect(() => {
    const clean = el => {
      if (!el || el.nodeType !== 1) return;
      const fix = n => {
        if (!n.hasAttribute('title')) return;
        const t = n.getAttribute('title');
        if (t && !n.hasAttribute('aria-label') && !(n.textContent || '').trim()) n.setAttribute('aria-label', t);
        n.removeAttribute('title');
      };
      fix(el);
      el.querySelectorAll && el.querySelectorAll('[title]').forEach(fix);
    };
    clean(document.body);
    const mo = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'attributes') clean(m.target);
        else m.addedNodes.forEach(clean);
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
    return () => mo.disconnect();
  }, []);
  return null;
}
