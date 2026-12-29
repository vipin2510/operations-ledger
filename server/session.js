// Long-lived app session. A Google ID token only lives ~1 hour, so after a successful Google sign-in the server hands
// the browser its own signed session token (30 days, renewed each time the app is opened). Who may use the app is still
// decided per request from the users list, so removing someone locks them out immediately.
//   token = "ols." + base64url({ email, x: expiry-ms }) + "." + hmac
// Secret: SESSION_SECRET, else derived from the server's database key, else random per process (sessions then reset on restart).
import crypto from 'node:crypto';

export const SESSION_PREFIX = 'ols.';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
let fallback = null;
export const sessionSecret = () => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (k) return crypto.createHash('sha256').update('ledgeop-session:' + k).digest('hex');
  return (fallback = fallback || crypto.randomBytes(32).toString('hex'));
};
const mac = p => crypto.createHmac('sha256', sessionSecret()).update(p).digest('base64url');

export function signSession(email, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ email, x: now + SESSION_TTL_MS })).toString('base64url');
  return SESSION_PREFIX + payload + '.' + mac(payload);
}
export const isSession = t => typeof t === 'string' && t.startsWith(SESSION_PREFIX);
export function readSession(token, now = Date.now()) {
  if (!isSession(token)) return null;
  const [payload, sig] = token.slice(SESSION_PREFIX.length).split('.');
  if (!payload || !sig) return null;
  const good = mac(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const o = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); return o.x > now && o.email ? String(o.email) : null; } catch { return null; }
}
