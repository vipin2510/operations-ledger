import { useEffect, useRef } from 'react';

// Layered sine waves along the bottom edge. `mode` picks the motion:
//   idle      – barely moving
//   listening – height follows the live microphone level (levelRef.current, 0..1)
//   thinking  – slow, steady swell
//   speaking  – livelier swell while the assistant talks
export function Waves({ mode, levelRef }) {
  const ref = useRef(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return undefined;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, t = 0, amp = 0.06, w = 0, h = 0;

    const resize = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const layers = [
      { c: 'rgba(31, 77, 58, 0.55)', f: 1.1, s: 0.9, p: 0, k: 1 },
      { c: 'rgba(161, 104, 53, 0.42)', f: 1.7, s: -1.25, p: 2, k: 0.85 },
      { c: 'rgba(79, 154, 120, 0.38)', f: 2.5, s: 1.6, p: 4, k: 0.7 },
    ];

    const frame = () => {
      const m = modeRef.current;
      t += 0.016;
      let target = 0.05;
      if (m === 'listening') target = 0.09 + Math.min(1, (levelRef && levelRef.current) || 0) * 0.9;
      else if (m === 'thinking') target = 0.16 + 0.05 * Math.sin(t * 3);
      else if (m === 'speaking') target = 0.3 + 0.2 * Math.abs(Math.sin(t * 5.1)) * (0.6 + 0.4 * Math.sin(t * 1.7));
      if (still) target = Math.min(target, 0.12);
      amp += (target - amp) * 0.12;

      ctx.clearRect(0, 0, w, h);
      const mid = h * 0.64;
      const speed = m === 'thinking' ? 2.2 : 1;
      for (const L of layers) {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 6; x += 6) {
          const nx = Math.min(1, x / w);
          const taper = Math.sin(nx * Math.PI);            // calm toward the edges
          const y = mid + Math.sin(nx * Math.PI * 2 * L.f + t * L.s * speed + L.p) * h * 0.36 * amp * taper * L.k;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = L.c;
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [levelRef]);

  return <canvas ref={ref} className="vo-waves" aria-hidden="true" />;
}
