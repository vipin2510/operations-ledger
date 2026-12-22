// Connectors: each user links their own accounts (Google Calendar now) with one click.
//   GET  /api/connectors            → my connections  { google: { available, connected, account, connectedAt }, redirectUri }
//   GET  /api/connectors?all=1      → (admins) who is connected: { people: { "<email>": { google: true } } }
//   POST /api/connectors { action: 'google-start' }       → { url }  (send the browser there)
//   POST /api/connectors { action: 'google-disconnect' }  → { ok }
//   GET  /api/connectors/google/callback?code&state       → Google redirects here; stores the token, then returns to /connectors
import { requireGate } from '../gate.js';
import { googleConfig, authUrl, redirectUri, readState, exchangeCode, accountFromIdToken, getGoogle, setGoogle, revokeGoogle, connectedEmails, GOOGLE_SCOPES } from '../connectors.js';

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const me = req.user.email;
  const g = googleConfig();
  try {
    if (req.method === 'GET') {
      if (req.query && req.query.all) {
        if (!req.user.perms.users) return res.status(403).json({ error: 'Only users with the “manage users” right can see this.' });
        const set = await connectedEmails();
        return res.status(200).json({ people: Object.fromEntries([...set].map(e => [e, { google: true }])) });
      }
      const conn = await getGoogle(me);
      return res.status(200).json({
        google: { available: g.available, connected: !!(conn && conn.refreshToken), account: conn ? conn.account : '', connectedAt: conn ? conn.connectedAt : null },
        redirectUri: req.user.perms.users ? redirectUri(req) : undefined,
      });
    }
    if (req.method === 'POST') {
      const action = req.body && req.body.action;
      if (action === 'google-start') {
        if (!g.available) return res.status(400).json({ error: 'Google connect isn’t set up on the server yet (GOOGLE_CLIENT_SECRET is missing).' });
        return res.status(200).json({ url: authUrl(req, me) });
      }
      if (action === 'google-disconnect') { await revokeGoogle(me); return res.status(200).json({ ok: true }); }
      return res.status(400).json({ error: 'Unknown action.' });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}

export async function googleCallback(req, res) {
  const back = q => res.redirect(302, '/connectors' + q);
  const g = googleConfig();
  const { code, state, error } = req.query || {};
  if (error) return back('?error=' + encodeURIComponent(String(error)));
  const email = g.available ? readState(state, g.secret) : null;
  if (!email || !code) return back('?error=' + encodeURIComponent('That connect link expired — try again.'));
  try {
    const t = await exchangeCode(String(code), redirectUri(req));
    if (!t.refresh_token) return back('?error=' + encodeURIComponent('Google did not return offline access — remove ledgeop from your Google account permissions and try again.'));
    if (!String(t.scope || '').includes('calendar.events')) return back('?error=' + encodeURIComponent('Calendar permission was not granted.'));
    await setGoogle(email, { refreshToken: t.refresh_token, account: accountFromIdToken(t.id_token) || email, scope: t.scope || GOOGLE_SCOPES, connectedAt: new Date().toISOString() });
    return back('?connected=google');
  } catch (e) { return back('?error=' + encodeURIComponent(e.message)); }
}
