// Stateless signed tokens for the Claude connector: client ids, authorization codes, access and refresh tokens.
//   token = "olm." + base64url({ k: kind, d: data, x: expiry-ms }) + "." + hmac   (key is separate from the app's session key)
import crypto from 'node:crypto';
import { sessionSecret } from '../session.js';

const key = () => crypto.createHmac('sha256', sessionSecret()).update('ledgeop-mcp-v1').digest();
const mac = p => crypto.createHmac('sha256', key()).update(p).digest('base64url');

export function sign(kind, data, ttlMs, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ k: kind, d: data, x: now + ttlMs })).toString('base64url');
  return 'olm.' + payload + '.' + mac(payload);
}
export function read(kind, token, now = Date.now()) {
  if (typeof token !== 'string' || !token.startsWith('olm.')) return null;
  const [payload, sig] = token.slice(4).split('.');
  if (!payload || !sig) return null;
  const good = mac(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const o = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); return o.k === kind && o.x > now ? o.d : null; } catch { return null; }
}
export const pkceChallenge = verifier => crypto.createHash('sha256').update(String(verifier)).digest('base64url');
