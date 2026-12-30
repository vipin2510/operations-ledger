// Connectors: each user links their own accounts (Google Calendar now) with one click.
//   GET  /api/connectors            → my connections  { google: { available, connected, account, connectedAt }, redirectUri }
//   GET  /api/connectors?all=1      → (admins) who is connected: { people: { "<email>": { google: true } } }
//   POST /api/connectors { action: 'google-start' }       → { url }  (send the browser there)
//   POST /api/connectors { action: 'google-disconnect' }  → { ok }
//   GET  /api/connectors/google/callback?code&state       → Google redirects here; stores the token, then returns to /connectors
import { requireGate, loadAccess, saveAccess } from '../gate.js';
import { cleanPhone } from '../access.js';
import { readRow, writeRow, withLock } from '../store.js';

// A team member's WhatsApp number and their Contacts entry are the same thing: saving the number puts it on their contact (created if there is none), clearing it clears it there too.
export async function syncContact(u, phone) {
  await withLock('main', async () => {
    const doc = await readRow('main', null);
    if (!doc || typeof doc !== 'object') return;
    const list = Array.isArray(doc.people) ? doc.people : [];
    const nm = String(u.name || '').trim().toLowerCase(), em = String(u.email || '').trim().toLowerCase();
    const p = list.find(x => (x.email && String(x.email).trim().toLowerCase() === em) || (nm && String(x.name || '').trim().toLowerCase() === nm));
    if (p) { if ((p.phone || '') === phone) return; p.phone = phone; if (!p.email) p.email = u.email; }
    else if (phone) list.push({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: u.name || u.email, phone, email: u.email, role: u.role || '', note: '' });
    else return;
    doc.people = list;
    await writeRow('main', doc);
  });
}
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
        const a = await loadAccess();
        return res.status(200).json({ people: Object.fromEntries([...set].map(e => [e, { google: true }])), whatsapp: Object.fromEntries((a.users || []).filter(u => u.phone).map(u => [u.email, u.phone])) });
      }
      const conn = await getGoogle(me);
      const mine = ((await loadAccess()).users || []).find(u => u.email === me);
      return res.status(200).json({
        whatsapp: { phone: (mine && mine.phone) || '' },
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
      // WhatsApp: you give your own number and you are connected. Whoever manages the team can set anybody's.
      if (action === 'whatsapp-save' || action === 'whatsapp-remove') {
        const target = String((req.body && req.body.email) || me).trim().toLowerCase();
        if (target !== me.toLowerCase() && !req.user.perms.users) return res.status(403).json({ error: 'Only an admin or the CEO can set someone else’s WhatsApp number.' });
        const phone = action === 'whatsapp-save' ? cleanPhone(req.body && req.body.phone) : '';
        if (action === 'whatsapp-save' && !phone) return res.status(400).json({ error: 'Enter a valid phone number (10 digits, or with the country code).' });
        const a = await loadAccess();
        const u = (a.users || []).find(x => x.email.toLowerCase() === target);
        if (!u) return res.status(404).json({ error: target === me.toLowerCase() ? 'You are not on the team list yet — ask an admin to add you.' : 'That person is not on the team list.' });
        u.phone = phone;
        await saveAccess({ users: a.users, roles: a.roles, chains: a.chains });
        try { await syncContact(u, phone); } catch { /* the number is saved on the team either way */ }
        return res.status(200).json({ ok: true, email: u.email, phone });
      }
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
