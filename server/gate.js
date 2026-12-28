// Shared Google ID-token gate. Files starting with "_" are not exposed as routes.
// Verifies the Google Sign-In ID token (sent as Authorization: Bearer <id_token>) via
// Google's tokeninfo endpoint, checks audience + verified email. Who may actually use the app is decided by the
// users list stored in the database (the 'access' document) — there is no allow-list in the environment.
//
// Env: GOOGLE_CLIENT_ID (the Web OAuth client id). If unset, the gate is OFF (open).

import { isSession, readSession } from './session.js';

const TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo?id_token=';

export function gateConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  return { clientId, enabled: !!clientId };
}

export async function verifyGate(req) {
  const { clientId, enabled } = gateConfig();
  if (!enabled) return { ok: true, open: true };
  const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'Sign-in required.' };
  if (isSession(token)) {
    const email = readSession(token);
    return email ? { ok: true, email } : { ok: false, status: 401, error: 'Session expired — sign in again.' };
  }
  try {
    const r = await fetch(TOKENINFO + encodeURIComponent(token));
    if (!r.ok) return { ok: false, status: 401, error: 'Invalid or expired sign-in.' };
    const p = await r.json();
    if (p.aud !== clientId) return { ok: false, status: 401, error: 'Sign-in token audience mismatch.' };
    if (p.exp && Number(p.exp) < Math.floor(Date.now() / 1000)) return { ok: false, status: 401, error: 'Sign-in expired — sign in again.' };
    const email = (p.email || '').toLowerCase();
    const verified = p.email_verified === true || p.email_verified === 'true';
    if (!email || !verified) return { ok: false, status: 401, error: 'Email not verified on this Google account.' };
    return { ok: true, email };
  } catch (e) {
    return { ok: false, status: 502, error: 'Auth check failed: ' + e.message };
  }
}

// ── users & roles ──────────────────────────────────────────────────────────
// Signing in with Google proves who you are; the "access" row decides what you may do.
//   access = { users: [{ email, name, role, active, addedAt }], roles: { key: { label, perms } } }
import { readRow, writeRow, withLock } from './store.js';
import { DEFAULT_ROLES, cleanRoles, cleanChains, roleRank, setRoleRanks } from './access.js';

let cache = null;
export const invalidateAccess = () => { cache = null; };

export async function loadAccess() {
  if (cache && Date.now() - cache.at < 8000) return cache.value;
  const value = await withLock('access', async () => {
    let a = await readRow('access', null);
    if (!a || typeof a !== 'object') a = { users: [], roles: {} };
    a.roles = cleanRoles(Object.keys(a.roles || {}).length ? a.roles : DEFAULT_ROLES);
    a.chains = cleanChains(a.chains);
    setRoleRanks(a.roles);
    if (!Array.isArray(a.users)) a.users = [];
    return a;
  });
  cache = { at: Date.now(), value };
  return value;
}

export async function saveAccess(a) {
  await withLock('access', () => writeRow('access', a));
  invalidateAccess();
}

const LOCAL = { email: 'local@dev', name: 'Local admin', role: 'admin', roleLabel: 'Admin', rank: 5, chain: '', open: true };

// An admin can work "as" another role (header X-View-As: developer) to see and do exactly what that role can — same account, same login.
// Only admins are ever downgraded this way; anyone else's header is ignored, and it can never raise rights.
function viewAs(user, req, access) {
  if (!user.canSwitch) return user;
  const want = String((req.headers && req.headers['x-view-as']) || '').trim().toLowerCase();
  const r = want && want !== 'admin' && access.roles[want];
  if (!r) return user;
  return { ...user, role: want, roleLabel: r.label, perms: r.perms, rank: roleRank(want), viewAs: want };
}

// → { ok:true, user:{ email, name, role, roleLabel, perms } } or { ok:false, status, error }
export async function resolveUser(req) {
  const g = await verifyGate(req);
  if (!g.ok) return g;
  let access;
  try { access = await loadAccess(); } catch (e) { return { ok: false, status: 500, error: e.message }; }
  if (g.open) return { ok: true, user: viewAs({ ...LOCAL, perms: access.roles.admin.perms, canSwitch: true }, req, access) };
  let u = access.users.find(x => x.email === g.email);
  // The users list lives in the database. An empty list admits nobody — seed the first admin with db/0004_seed_admin.sql.
  if (!u && !access.users.length) return { ok: false, status: 403, error: 'No users are set up yet. Add the first admin in the database (db/0004_seed_admin.sql).', email: g.email, notAllowed: true };
  if (!u || u.active === false) return { ok: false, status: 403, error: 'Not authorized: ' + g.email + '. Ask an admin to add you.', email: g.email, notAllowed: true };
  const role = access.roles[u.role] || access.roles.intern || { label: u.role, perms: DEFAULT_ROLES.intern.perms };
  const user = { email: u.email, name: u.name || u.email.split('@')[0], role: u.role, roleLabel: role.label, perms: role.perms, rank: roleRank(u.role), chain: access.chains && access.chains[u.chain] ? u.chain : '' };
  if (u.role === 'admin') user.canSwitch = true;
  return { ok: true, user: viewAs(user, req, access) };
}

// For ESM handlers: true if the request may proceed (and sets req.user); otherwise writes 401/403 and returns false.
export async function requireGate(req, res) {
  const r = await resolveUser(req);
  if (r.ok) { req.user = r.user; return true; }
  res.status(r.status || 401).json({ error: r.error, gate: true, notAllowed: !!r.notAllowed });
  return false;
}
