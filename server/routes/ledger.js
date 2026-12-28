// Operations Ledger — data endpoint. Storage: Supabase (or a local file in dev), see ../store.js.
//
//   GET  /api/ledger                → { data }  the ledger, filtered to what the signed-in user may see
//   POST /api/ledger { patch }      → applies only the changes the user's role allows
//   POST /api/ledger { data }       → legacy full-document save (converted to a patch, same checks)
//
// Every write is checked here against the user's role; the client UI is only a convenience.
import { requireGate, loadAccess } from '../gate.js';
import { readRow, writeRow, withLock, StoreError } from '../store.js';
import { applyPatch, filterDoc, roleRank } from '../access.js';
import { makePatch, isEmptyPatch } from '../../shared/patch.js';
import { addAssignmentsToCalendars } from '../assignCalendar.js';

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const user = req.user;
  try {
    if (req.method === 'GET') {
      const doc = await readRow('main', {});
      // An admin can use the app "as" another role: tell them which roles are on offer (highest rank first).
      let viewRoles = [];
      if (user.canSwitch) { const a = await loadAccess(); viewRoles = Object.entries(a.roles || {}).filter(([k]) => k !== 'admin').map(([k, r]) => ({ key: k, label: r.label })).sort((x, y) => roleRank(y.key) - roleRank(x.key)); }
      return res.status(200).json({ data: filterDoc(doc, user), me: { email: user.email, name: user.name, role: user.role, roleLabel: user.roleLabel, rank: user.rank, perms: user.perms, canSwitch: !!user.canSwitch, viewAs: user.viewAs || null, viewRoles } });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
      body = body && typeof body === 'object' ? body : {};
      if (JSON.stringify(body).length > 4000000) return res.status(413).json({ error: 'Payload too large.' });
      const hasPatch = body.patch && typeof body.patch === 'object';
      const hasData = body.data && typeof body.data === 'object';
      if (!hasPatch && !hasData) return res.status(400).json({ error: 'Expected { patch } or { data }.' });

      const result = await withLock('main', async () => {
        const current = await readRow('main', {});
        const patch = hasPatch ? body.patch : makePatch(filterDoc(current, user), body.data);
        if (isEmptyPatch(patch)) return { denied: [] };
        const access = await loadAccess();
        const { doc, denied, requested } = applyPatch(current, patch, user, undefined, { users: access.users, roles: access.roles, chain: user.chain });
        await writeRow('main', doc);
        return { denied, requested, before: current, after: doc };
      });
      // Work newly allotted to someone goes on their Google calendar (never blocks or fails the save).
      const calendar = result.after ? await Promise.race([addAssignmentsToCalendars(result.before, result.after, user.name), new Promise(r => setTimeout(() => r(null), 8000))]) : null;
      return res.status(200).json({ ok: true, denied: result.denied, requested: result.requested || [], calendar });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    return res.status(e instanceof StoreError ? 500 : 502).json({ error: e.message });
  }
}
