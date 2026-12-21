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

// ── users & roles ──────────────────────────────────────────────────────────
// Signing in with Google proves who you are; the "access" row decides what you may do.
//   access = { users: [{ email, name, role, active, addedAt }], roles: { key: { label, perms } } }
import { readRow, writeRow, withLock } from './store.js';
import { DEFAULT_ROLES, cleanRoles } from './access.js';

let cache = null;
export const invalidateAccess = () => { cache = null; };

export async function loadAccess() {
  if (cache && Date.now() - cache.at < 8000) return cache.value;
  const value = await withLock('access', async () => {
    let a = await readRow('access', null);
    if (!a || typeof a !== 'object') a = { users: [], roles: {} };
    a.roles = cleanRoles(Object.keys(a.roles || {}).length ? a.roles : DEFAULT_ROLES);
    if (!Array.isArray(a.users)) a.users = [];
    // First run: everyone already on ALLOWED_EMAILS keeps full access (as admin).
    if (!a.users.length) {
      const { allowed } = gateConfig();
      if (allowed.length) {
        a.users = allowed.map(email => ({ email, name: email.split('@')[0], role: 'admin', active: true, addedAt: new Date().toISOString() }));
        await writeRow('access', a);
      }
    }
    return a;
  });
  cache = { at: Date.now(), value };
  return value;
}

export async function saveAccess(a) {
  await withLock('access', () => writeRow('access', a));
  invalidateAccess();
}

const LOCAL = { email: 'local@dev', name: 'Local admin', role: 'admin', roleLabel: 'Admin', open: true };

// → { ok:true, user:{ email, name, role, roleLabel, perms } } or { ok:false, status, error }
export async function resolveUser(req) {
  const g = await verifyGate(req);
  if (!g.ok) return g;
  let access;
  try { access = await loadAccess(); } catch (e) { return { ok: false, status: 500, error: e.message }; }
  if (g.open) return { ok: true, user: { ...LOCAL, perms: access.roles.admin.perms } };
  let u = access.users.find(x => x.email === g.email);
  if (!u && !access.users.length) {
    // Nobody is set up yet and no allow-list exists: the first person to sign in becomes the admin.
    u = { email: g.email, name: g.email.split('@')[0], role: 'admin', active: true, addedAt: new Date().toISOString() };
    access.users.push(u);
    await saveAccess(access);
  }
  if (!u || u.active === false) return { ok: false, status: 403, error: 'Not authorized: ' + g.email + '. Ask an admin to add you.', email: g.email, notAllowed: true };
  const role = access.roles[u.role] || access.roles.intern || { label: u.role, perms: DEFAULT_ROLES.intern.perms };
  return { ok: true, user: { email: u.email, name: u.name || u.email.split('@')[0], role: u.role, roleLabel: role.label, perms: role.perms } };
}

// For ESM handlers: true if the request may proceed (and sets req.user); otherwise writes 401/403 and returns false.
export async function requireGate(req, res) {
  const r = await resolveUser(req);
  if (r.ok) { req.user = r.user; return true; }
  res.status(r.status || 401).json({ error: r.error, gate: true, notAllowed: !!r.notAllowed });
  return false;
}
