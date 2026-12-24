// Users & roles. Needs the "users" permission (Admin by default).
//   GET  /api/access                  → { users, roles }
//   POST /api/access { users, roles } → replaces both (validated)
import { requireGate, loadAccess, saveAccess } from '../gate.js';
import { cleanRoles, roleRank } from '../access.js';
import { wouldCycle } from '../report.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  // Anyone signed in may see WHO is in the organisation (names only) — it feeds the "assign to" suggestions.
  if (req.method === 'GET' && req.query && req.query.roster) {
    try {
      const a = await loadAccess();
      const roster = (a.users || []).filter(u => u.active !== false).map(u => ({ name: u.name, role: u.role, rank: roleRank(u.role) }));
      return res.status(200).json({ roster });
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  if (!req.user.perms.users) {
    // Everyone signed in can LOOK at the team and what each role can do (so they know who they work with) — but not change it,
    // and without private details (calendar IDs).
    if (req.method === 'GET') {
      try {
        const a = await loadAccess();
        // …and only the people at their own level or below (peers and juniors) — not the ones above them.
        const mine = roleRank(req.user.role);
        const seen = (a.users || []).filter(u => roleRank(u.role) <= mine || u.email === req.user.email);
        const ok = new Set(seen.map(u => u.email));
        const users = seen.map(u => ({ email: u.email, name: u.name, role: u.role, active: u.active !== false, reportsTo: ok.has(u.reportsTo) ? u.reportsTo : '' }));
        const roles = Object.fromEntries(Object.entries(a.roles || {}).filter(([k]) => roleRank(k) <= mine));
        return res.status(200).json({ users, roles, readOnly: true });
      } catch (e) { return res.status(500).json({ error: e.message }); }
    }
    return res.status(403).json({ error: 'Only users with the “manage users” right can do this.' });
  }
  try {
    if (req.method === 'GET') {
      const a = await loadAccess();
      return res.status(200).json({ users: a.users, roles: a.roles });
    }
    if (req.method === 'POST') {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const current = await loadAccess();
      const roles = body.roles ? cleanRoles(body.roles) : current.roles;
      const seen = new Set();
      const seenNames = new Set();
      const users = [];
      for (const u of Array.isArray(body.users) ? body.users : current.users) {
        const email = String((u && u.email) || '').trim().toLowerCase();
        if (!EMAIL.test(email)) return res.status(400).json({ error: 'Invalid email: ' + (email || '(blank)') });
        if (seen.has(email)) return res.status(400).json({ error: 'Duplicate user: ' + email });
        seen.add(email);
        const nm = String(u.name || '').trim().toLowerCase() || email.split('@')[0];      // one person = one login = one role: the same name can't be on the list twice either
        if (seenNames.has(nm)) return res.status(400).json({ error: 'Duplicate person: “' + (String(u.name || '').trim() || nm) + '” is on the list twice. One person can have only one role.' });
        seenNames.add(nm);
        const role = roles[u.role] ? u.role : null;
        if (!role) return res.status(400).json({ error: 'Unknown role for ' + email });
        const prev = current.users.find(x => x.email === email);
        users.push({ email, name: String(u.name || '').trim().slice(0, 80) || email.split('@')[0], role, active: u.active !== false, reportsTo: String(u.reportsTo || '').trim().toLowerCase(), calendarId: String(u.calendarId || '').trim().slice(0, 200), addedAt: (prev && prev.addedAt) || new Date().toISOString() });
      }
      for (const u of users) {
        if (!u.reportsTo) continue;
        if (!users.some(x => x.email === u.reportsTo)) return res.status(400).json({ error: u.email + ' reports to someone who isn’t a user: ' + u.reportsTo });
        if (wouldCycle(users.filter(x => x !== u), u.email, u.reportsTo)) return res.status(400).json({ error: 'Reporting loop: ' + u.email + ' ↔ ' + u.reportsTo });
      }
      const admins = users.filter(u => u.active && roles[u.role].perms.users);
      if (!admins.length) return res.status(400).json({ error: 'At least one active user must keep the “manage users” right.' });
      if (!admins.some(u => u.email === req.user.email) && !req.user.open) return res.status(400).json({ error: 'You can’t remove your own admin access.' });
      await saveAccess({ users, roles });
      return res.status(200).json({ ok: true, users, roles });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
