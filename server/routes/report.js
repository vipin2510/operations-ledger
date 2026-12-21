// Daily report.
//   GET  /api/report?date=YYYY-MM-DD&tz=<minutes>  → you, plus everyone who reports to you (admins: everyone)
//   POST /api/report { date, text }                → add an entry to your own report for that day
//   POST /api/report { date, remove: id }          → remove one of your entries
import { requireGate, loadAccess } from '../gate.js';
import { readRow, writeRow, withLock } from '../store.js';
import { buildReport } from '../report.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const me = req.user;
  try {
    if (req.method === 'GET') {
      const tz = Number.isFinite(Number(req.query.tz)) ? Number(req.query.tz) : 0;
      const date = ISO.test(req.query.date || '') ? req.query.date : new Date(Date.now() - tz * 60000).toISOString().slice(0, 10);
      const [access, doc, reports] = await Promise.all([loadAccess(), readRow('main', {}), readRow('reports', { notes: [] })]);
      return res.status(200).json({ ...buildReport({ users: access.users, doc, notes: reports.notes }, me, date, tz, !!me.perms.users), me: { email: me.email, name: me.name } });
    }
    if (req.method === 'POST') {
      // Append an entry to your own report for that day, or remove one of yours: { date, remove: id }.
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      if (!ISO.test(b.date || '')) return res.status(400).json({ error: 'A valid date is required.' });
      const text = String(b.text || '').trim().slice(0, 1000);
      if (!text && !b.remove) return res.status(400).json({ error: 'Nothing to add.' });
      const entry = await withLock('reports', async () => {
        const r = await readRow('reports', { notes: [] });
        let notes = Array.isArray(r.notes) ? r.notes : [];
        if (b.remove) notes = notes.filter(n => !(n.email === me.email && n.date === b.date && (n.id || n.at) === b.remove));
        let added = null;
        if (text) {
          if (notes.filter(n => n.email === me.email && n.date === b.date).length >= 60) return null;
          added = { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), email: me.email, date: b.date, text, at: new Date().toISOString() };
          notes.push(added);
        }
        await writeRow('reports', { notes: notes.slice(-4000) });
        return added || {};
      });
      if (entry === null) return res.status(400).json({ error: 'That’s a lot of entries for one day (60 max).' });
      return res.status(200).json({ ok: true, entry });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
