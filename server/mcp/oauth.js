// OAuth 2.1 for the Claude connector (what claude.ai speaks to a "custom connector"): discovery documents, dynamic client
// registration, a Google sign-in page, authorization code + PKCE, access and refresh tokens. Only the e-mails in MCP_ALLOWED_EMAILS
// can ever get a token; with that variable empty the whole connector is switched off.
import { sign, read, pkceChallenge } from './tokens.js';
import { verifyGate, gateConfig, resolveUser } from '../gate.js';
import { signSession } from '../session.js';
import { readRow, writeRow, withLock } from '../store.js';

// Who may connect a Claude account lives in the database (row "mcp"), managed by an admin in Connectors — nothing in the environment.
let cache = null;
export async function allowedEmails() {
  if (cache && Date.now() - cache.at < 5000) return cache.list;
  const row = await readRow('mcp', { emails: [] });
  const list = [...new Set((Array.isArray(row && row.emails) ? row.emails : []).map(x => String(x).trim().toLowerCase()).filter(Boolean))];
  cache = { at: Date.now(), list };
  return list;
}
export async function saveAllowedEmails(emails) {
  const list = [...new Set(emails.map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 20);
  await withLock('mcp', () => writeRow('mcp', { emails: list }));
  cache = null;
  return list;
}
export const mcpEnabled = () => gateConfig().enabled;
export const isAllowed = async email => (await allowedEmails()).includes(String(email || '').toLowerCase());
export const baseUrl = req => (process.env.PUBLIC_URL || ('https://' + ((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost'))).replace(/\/+$/, '');

const ACCESS_MS = 60 * 60 * 1000, REFRESH_MS = 90 * 24 * 3600 * 1000, CODE_MS = 5 * 60 * 1000, CLIENT_MS = 400 * 24 * 3600 * 1000;
const okRedirect = u => { try { const x = new URL(u); return (x.protocol === 'https:' && /^(www\.)?claude\.(ai|com)$/.test(x.hostname)) || (x.protocol === 'http:' && (x.hostname === 'localhost' || x.hostname === '127.0.0.1')); } catch { return false; } };

export function resourceMetadata(req, res) {
  const b = baseUrl(req);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ resource: b + '/mcp', authorization_servers: [b], bearer_methods_supported: ['header'], resource_name: 'ledgeop' });
}
export function serverMetadata(req, res) {
  const b = baseUrl(req);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    issuer: b, authorization_endpoint: b + '/oauth/authorize', token_endpoint: b + '/oauth/token', registration_endpoint: b + '/oauth/register',
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['ledgeop'],
  });
}

// Dynamic client registration: the client id is itself a signed note of the redirect addresses it may use.
export function register(req, res) {
  const b = req.body || {};
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : [];
  if (!uris.length || !uris.every(okRedirect)) return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'Only claude.ai, claude.com and localhost redirect addresses are accepted.' });
  const client_id = sign('client', { ru: uris.slice(0, 5) }, CLIENT_MS);
  return res.status(201).json({ client_id, client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: String(b.client_name || 'Claude').slice(0, 80) });
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The page Claude sends you to: sign in with Google, and if it is the allowed account, hand back to Claude.
export async function authorizePage(req, res) {
  const q = req.query || {};
  const client = read('client', q.client_id);
  if (!client || !client.ru.includes(q.redirect_uri)) return res.status(400).send('Unknown connector or redirect address.');
  if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge) return res.status(400).send('This connector needs the authorization code flow with PKCE (S256).');
  const params = { client_id: q.client_id, redirect_uri: q.redirect_uri, state: String(q.state || ''), code_challenge: String(q.code_challenge) };
  const who = (await allowedEmails()).join(', ') || 'an account an admin has allowed';
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Claude to ledgeop</title>
<style>body{font:15px system-ui,sans-serif;background:#f6f4ea;color:#1b1b18;display:grid;place-items:center;min-height:100vh;margin:0}.c{background:#fff;border:1px solid #e3dfcf;border-radius:16px;padding:28px;max-width:380px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:8px 0;color:#555}#msg{min-height:20px;color:#a33;font-size:13px}</style></head>
<body><div class="c"><h1>Connect Claude to ledgeop</h1><p>Claude will be able to add tenders and tasks to ledgeop as <b>${esc(who)}</b>. Sign in with that Google account to allow it.</p><div id="g" style="display:flex;justify-content:center;margin:16px 0"></div><div id="msg"></div></div>
<script src="https://accounts.google.com/gsi/client" async defer></script>
<script>
const P=${JSON.stringify(params).replace(/</g, '\\u003c')};const CID=${JSON.stringify(gateConfig().clientId).replace(/</g, '\\u003c')};
function done(r){const m=document.getElementById('msg');m.textContent='Checking…';fetch('/oauth/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...P,credential:r.credential})}).then(x=>x.json()).then(j=>{if(j.redirect){m.style.color='#2a6b3a';m.textContent='Connected — going back to Claude…';location.href=j.redirect;}else m.textContent=j.error||'Not allowed.';}).catch(()=>{m.textContent='Could not reach the server.';});}
window.onload=()=>{const t=setInterval(()=>{if(window.google&&google.accounts){clearInterval(t);google.accounts.id.initialize({client_id:CID,callback:done});google.accounts.id.renderButton(document.getElementById('g'),{theme:'outline',size:'large',text:'signin_with'});}},100);};
</script></body></html>`);
}

// Google proved who this is; only an allowed, active ledgeop user gets an authorization code.
export async function confirm(req, res) {
  const b = req.body || {};
  const client = read('client', b.client_id);
  if (!client || !client.ru.includes(b.redirect_uri) || !b.code_challenge) return res.status(400).json({ error: 'Unknown connector.' });
  const g = await verifyGate({ headers: { authorization: 'Bearer ' + String(b.credential || '') } });
  if (!g.ok || !g.email) return res.status(401).json({ error: g.error || 'Google sign-in failed.' });
  if (!(await isAllowed(g.email))) return res.status(403).json({ error: g.email + ' is not allowed to connect Claude to ledgeop.' });
  const u = await resolveUser({ headers: { authorization: 'Bearer ' + signSession(g.email) } });
  if (!u.ok) return res.status(403).json({ error: u.error || 'Not a ledgeop user.' });
  const code = sign('code', { e: g.email, cc: String(b.code_challenge), ru: b.redirect_uri, cid: b.client_id }, CODE_MS);
  const url = new URL(b.redirect_uri); url.searchParams.set('code', code); if (b.state) url.searchParams.set('state', String(b.state));
  return res.status(200).json({ redirect: url.toString() });
}

const tokens = email => ({ access_token: sign('access', { e: email }, ACCESS_MS), token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: sign('refresh', { e: email }, REFRESH_MS), scope: 'ledgeop' });
export async function token(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const b = req.body || {};
  const bad = (error, d) => res.status(400).json({ error, error_description: d });
  if (b.grant_type === 'authorization_code') {
    const c = read('code', b.code);
    if (!c) return bad('invalid_grant', 'The code is wrong or has expired.');
    if (b.client_id !== c.cid || b.redirect_uri !== c.ru) return bad('invalid_grant', 'The code was issued to another client.');
    if (!b.code_verifier || pkceChallenge(b.code_verifier) !== c.cc) return bad('invalid_grant', 'PKCE check failed.');
    if (!(await isAllowed(c.e))) return bad('invalid_grant', 'Not allowed.');
    return res.status(200).json(tokens(c.e));
  }
  if (b.grant_type === 'refresh_token') {
    const r = read('refresh', b.refresh_token);
    if (!r || !(await isAllowed(r.e))) return bad('invalid_grant', 'Sign in again.');
    return res.status(200).json(tokens(r.e));
  }
  return bad('unsupported_grant_type');
}
