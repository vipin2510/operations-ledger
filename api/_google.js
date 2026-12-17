// Shared Google ID-token gate. Files starting with "_" are not exposed as routes.
// Verifies the Google Sign-In ID token (sent as Authorization: Bearer <id_token>) via
// Google's tokeninfo endpoint, checks audience + verified email + the allow-list.
//
// Env: GOOGLE_CLIENT_ID (the Web OAuth client id). If unset, the gate is OFF (open).
//      ALLOWED_EMAILS (comma-separated). If empty, any signed-in Google account passes.

const TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo?id_token=';

export function gateConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const allowed = (process.env.ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return { clientId, allowed, enabled: !!clientId };
}

export async function verifyGate(req) {
  const { clientId, allowed, enabled } = gateConfig();
  if (!enabled) return { ok: true, open: true };
  const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'Sign-in required.' };
  try {
    const r = await fetch(TOKENINFO + encodeURIComponent(token));
    if (!r.ok) return { ok: false, status: 401, error: 'Invalid or expired sign-in.' };
    const p = await r.json();
    if (p.aud !== clientId) return { ok: false, status: 401, error: 'Sign-in token audience mismatch.' };
    if (p.exp && Number(p.exp) < Math.floor(Date.now() / 1000)) return { ok: false, status: 401, error: 'Sign-in expired — sign in again.' };
    const email = (p.email || '').toLowerCase();
    const verified = p.email_verified === true || p.email_verified === 'true';
    if (!email || !verified) return { ok: false, status: 401, error: 'Email not verified on this Google account.' };
    if (allowed.length && !allowed.includes(email)) return { ok: false, status: 403, error: 'Not authorized: ' + email, email, notAllowed: true };
    return { ok: true, email };
  } catch (e) {
    return { ok: false, status: 502, error: 'Auth check failed: ' + e.message };
  }
}

// Convenience for ESM handlers: returns true if the request may proceed; otherwise writes the 401/403 and returns false.
export async function requireGate(req, res) {
  const g = await verifyGate(req);
  if (g.ok) return true;
  res.status(g.status || 401).json({ error: g.error, gate: true, notAllowed: !!g.notAllowed });
  return false;
}
