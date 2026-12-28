// Google Sign-In gate. If the server has GOOGLE_CLIENT_ID configured the app is gated:
// the user must sign in with an allowed account. If not configured, the app stays open.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, authToken, decodeEmail } from '../lib/api.js';
import { Splash } from '../components/Splash.jsx';

const AuthCtx = createContext({ phase: 'checking', email: null, gated: false, signOut: () => {} });
export const useAuth = () => useContext(AuthCtx);

function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let s = document.querySelector('script[data-gsi]');
    if (!s) {
      s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true; s.dataset.gsi = '1';
      document.head.appendChild(s);
    }
    s.addEventListener('load', () => resolve());
    s.addEventListener('error', () => reject(new Error('Could not load Google Sign-In.')));
    if (window.google?.accounts?.id) resolve();
  });
}

export function AuthProvider({ children }) {
  const [phase, setPhase] = useState('checking'); // checking | verifying (a saved sign-in is being checked) | gate (show the sign-in card) | open
  const [busy, setBusy] = useState(false);
  const [clientId, setClientId] = useState(null);
  const [email, setEmail] = useState(null);
  const [gated, setGated] = useState(false);
  const [error, setError] = useState('');
  const btnRef = useRef(null);

  const verify = useCallback(async () => {
    setBusy(true);
    try {
      const r = await api('/api/ledger');
      if (r.status === 403) {
        authToken.clear();
        setError(r.data.error || ('Not authorized' + (email ? ': ' + email : '') + '. Ask the admin to add your email.'));
        setPhase('gate');
        return;
      }
      if (r.status === 401) { authToken.clear(); setError(''); setPhase('gate'); return; }       // a saved sign-in that has expired: just show the sign-in card, no scary message
      // Swap the 1-hour Google token for a 30-day session (and renew an existing one), so leaving the site doesn't sign you out.
      const s = await api('/api/session', { method: 'POST' });
      if (s.ok && s.data.session) authToken.set(s.data.session);
      setPhase('open');
    } catch { setError('Network error — try again.'); setPhase('gate'); }
    finally { setBusy(false); }
  }, [email]);

  // 1. Ask the server whether a gate is configured.
  useEffect(() => {
    let alive = true;
    fetch('/api/auth-config').then(r => r.json()).catch(() => ({ enabled: false })).then(cfg => {
      if (!alive) return;
      if (!cfg.enabled) { setPhase('open'); return; }
      setClientId(cfg.clientId); setGated(true);
      const saved = authToken.get();
      if (saved) { setEmail(decodeEmail(saved)); setPhase('verifying'); } else setPhase('gate');       // a saved sign-in is checked behind the cover — the sign-in card only appears if it is really needed
    });
    return () => { alive = false; };
  }, []);

  // 2a. A saved sign-in: check it.
  useEffect(() => { if (phase === 'verifying') verify(); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2b. The sign-in card: render the Google button.
  useEffect(() => {
    if (phase !== 'gate' || !clientId) return undefined;
    let cancelled = false;
    loadGsi().then(() => {
      if (cancelled) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        auto_select: true,
        callback: resp => {
          const tok = resp && resp.credential;
          if (!tok) { setError('Sign-in failed. Try again.'); return; }
          authToken.set(tok); setEmail(decodeEmail(tok)); setError('');
          verify();
        },
      });
      if (btnRef.current) window.google.accounts.id.renderButton(btnRef.current, { theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'pill' });
    }).catch(e => setError(e.message));
    return () => { cancelled = true; };
  }, [phase, clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Forget this device's sign-in (Google token + 30-day session) and go to the public home page.
  const signOut = useCallback(() => {
    authToken.clear();
    try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* ignore */ }
    window.location.assign('/?home=1');
  }, []);

  return (
    <AuthCtx.Provider value={{ phase, email, gated, signOut }}>
      {children}
      <Splash show={phase === 'checking' || phase === 'verifying'} />
      {phase === 'gate' && (
        <div className="gate-overlay">
          <div className="gate-card">
            <img src="/logo.svg" alt="ledgeop" width="56" height="56" style={{ display: 'block', margin: '0 auto 10px' }} />
            <div className="brand-strip" style={{ marginBottom: 14 }}>Cerebro Tech AI · ledgeop</div>
            <h2 className="gate-title">Sign in to continue</h2>
            <p className="gate-sub">This ledger is private. Sign in with your authorized Google account.</p>
            <div ref={btnRef} style={{ display: 'flex', justifyContent: 'center', minHeight: 44 }} />
            <div className="gate-err">{busy ? 'Signing you in…' : error}</div>
            <div className="gate-legal"><a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener">Terms of Service</a></div>
          </div>
        </div>
      )}
    </AuthCtx.Provider>
  );
}
