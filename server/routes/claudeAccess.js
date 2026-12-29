// Which Google accounts may link their Claude to ledgeop (the connector). Needs the "manage users" right.
//   GET  /api/claude-access            → { emails, url }
//   POST /api/claude-access { emails } → replaces the list
import { requireGate } from '../gate.js';
import { allowedEmails, saveAllowedEmails, baseUrl } from '../mcp/oauth.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  if (!req.user.perms.users) return res.status(403).json({ error: 'Only users with the “manage users” right can do this.' });
  try {
    if (req.method === 'GET') return res.status(200).json({ emails: await allowedEmails(), url: baseUrl(req) + '/mcp' });
    if (req.method === 'POST') {
      const list = Array.isArray(req.body && req.body.emails) ? req.body.emails.map(x => String(x).trim().toLowerCase()).filter(Boolean) : [];
      const bad = list.find(x => !EMAIL.test(x));
      if (bad) return res.status(400).json({ error: 'Not a valid email: ' + bad });
      return res.status(200).json({ ok: true, emails: await saveAllowedEmails(list), url: baseUrl(req) + '/mcp' });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
