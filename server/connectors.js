// Per-user connectors (Google Calendar today). A user clicks "Connect" → Google consent → we keep their refresh token in the
// 'connectors' row of the database (never sent to the browser) and use it to act on their behalf (e.g. add events to their calendar).
//   connectors = { "<email>": { google: { refreshToken, account, scope, connectedAt } } }
// Env: GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET (the same Web OAuth client used for sign-in), optional PUBLIC_URL (https://your.host).
import crypto from 'node:crypto';
import { readRow, writeRow, withLock } from './store.js';

export const ROW = 'connectors';
export const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export const googleConfig = () => {
  const id = (process.env.GOOGLE_CLIENT_ID || '').trim(), secret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return { id, secret, available: !!(id && secret) };
};
export function publicUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.trim().replace(/\/+$/, '');
  const h = (req && req.headers) || {};
  const proto = String(h['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto}://${String(h['x-forwarded-host'] || h.host || 'localhost').split(',')[0].trim()}`;
}
export const redirectUri = req => publicUrl(req) + '/api/connectors/google/callback';

/* ── signed "state" so the callback (a plain browser redirect, no auth header) knows who is connecting ── */
const b64 = v => Buffer.from(v).toString('base64url');
const mac = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');
export function signState(email, secret, now = Date.now(), ttlMs = 10 * 60 * 1000) {
  const payload = b64(JSON.stringify({ e: email, x: now + ttlMs }));
  return payload + '.' + mac(payload, secret);
}
export function readState(state, secret, now = Date.now()) {
  const [payload, sig] = String(state || '').split('.');
  if (!payload || !sig || !secret) return null;
  const good = mac(payload, secret);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const o = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); return o.x > now && o.e ? String(o.e) : null; } catch { return null; }
}

export function authUrl(req, email) {
  const g = googleConfig();
  const q = new URLSearchParams({
    client_id: g.id, redirect_uri: redirectUri(req), response_type: 'code', scope: GOOGLE_SCOPES,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', login_hint: email || '', state: signState(email, g.secret),
  });
  return AUTH_URL + '?' + q;
}

/* ── storage ── */
const loadAll = async () => { const v = await readRow(ROW, {}); return v && typeof v === 'object' ? v : {}; };
export const getGoogle = async email => (await loadAll())[email]?.google || null;
export async function connectedEmails() {
  const all = await loadAll();
  return new Set(Object.keys(all).filter(e => all[e] && all[e].google && all[e].google.refreshToken));
}
export const setGoogle = (email, data) => withLock(ROW, async () => {
  const all = await loadAll(); all[email] = { ...(all[email] || {}), google: data }; await writeRow(ROW, all);
});
export const removeGoogle = email => withLock(ROW, async () => {
  const all = await loadAll(); if (all[email]) { delete all[email].google; if (!Object.keys(all[email]).length) delete all[email]; await writeRow(ROW, all); }
});

/* ── Google calls ── */
const form = o => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
export async function exchangeCode(code, redirect) {
  const g = googleConfig();
  const r = await fetch(TOKEN_URL, form({ code, client_id: g.id, client_secret: g.secret, redirect_uri: redirect, grant_type: 'authorization_code' }));
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(d.error_description || d.error || ('Google token error ' + r.status));
  return d;
}
export function accountFromIdToken(idToken) {      // straight from Google over TLS, only used to display which account connected
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')).email || ''; } catch { return ''; }
}
const cache = new Map();                            // email → { token, exp }
export async function googleAccessToken(email) {
  const hit = cache.get(email);
  if (hit && hit.exp > Date.now() + 60000) return hit.token;
  const conn = await getGoogle(email);
  if (!conn || !conn.refreshToken) throw new Error('not connected');
  const g = googleConfig();
  const r = await fetch(TOKEN_URL, form({ refresh_token: conn.refreshToken, client_id: g.id, client_secret: g.secret, grant_type: 'refresh_token' }));
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(d.error === 'invalid_grant' ? 'Google access was revoked — reconnect in Connectors' : (d.error_description || d.error || ('Google token error ' + r.status)));
  cache.set(email, { token: d.access_token, exp: Date.now() + (Number(d.expires_in) || 3600) * 1000 });
  return d.access_token;
}
export async function revokeGoogle(email) {
  const conn = await getGoogle(email);
  cache.delete(email);
  if (conn && conn.refreshToken) { try { await fetch(REVOKE_URL, form({ token: conn.refreshToken })); } catch { /* best effort */ } }
  await removeGoogle(email);
}
