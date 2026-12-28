import { useEffect, useState } from 'react';

// Full-screen "opening ledgeop…" cover shown while we find out who is signing in and load their data, so nobody ever sees a
// flash of the sign-in card or of the wrong screen. When `show` turns false it fades away instead of vanishing.
export function Splash({ show }) {
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) { setMounted(true); return undefined; }
    const t = setTimeout(() => setMounted(false), 420);
    return () => clearTimeout(t);
  }, [show]);
  if (!mounted) return null;
  return (
    <div className={'splash' + (show ? '' : ' out')} role="status" aria-live="polite" aria-label="Opening ledgeop">
      <div className="splash-in">
        <img src="/logo.svg" alt="" width="64" height="64" className="splash-logo" />
        <div className="splash-name">ledgeop</div>
        <div className="splash-bar" aria-hidden="true"><span /></div>
      </div>
    </div>
  );
}
