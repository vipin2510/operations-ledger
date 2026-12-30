// The review sheet for tenders that arrived from Claude.
//   GET  /api/tender-inbox                    → { items }   each: { id, status, name, tender, by, at, exists, projectId }
//   POST /api/tender-inbox { action, id }     → action: keep | discard | undo | keepAll
// Keeping adds the project (GeM Tenders pipeline) and its "submit the bid" task as the person who clicks, with their own permissions.
import { requireGate } from '../gate.js';
import { listInbox, updateItem, readPdf } from '../tenderInbox.js';
import { readRow } from '../store.js';
import { filterDoc } from '../access.js';
import { storeTender, removeKept } from '../mcp/tools.js';

const lc = s => String(s || '').trim().toLowerCase();

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const pj = req.user.perms && req.user.perms.projects;
  if (!pj || !pj.create) return res.status(403).json({ error: 'Only people who can create projects can review tenders.' });
  try {
    if (req.method === 'GET' && req.query && req.query.pdf) {
      const buf = await readPdf(String(req.query.pdf));
      if (!buf) return res.status(404).json({ error: 'No saved copy of this tender PDF.' });
      res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', 'inline; filename="tender.pdf"'); res.setHeader('Cache-Control', 'private, max-age=600');
      return res.status(200).end(buf);
    }
    if (req.method === 'GET') return res.status(200).json({ items: await withExists(req.user, await listInbox()) });
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Method not allowed.' }); }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (b.action === 'keepAll') {
      let n = 0, failed = 0;
      for (const it of (await listInbox()).filter(i => i.status === 'pending')) { try { await keep(req.user, it.id); n++; } catch { failed++; } }
      return res.status(200).json({ ok: true, kept: n, failed, items: await withExists(req.user, await listInbox()) });
    }
    const id = String(b.id || '');
    if (b.action === 'keep') { try { await keep(req.user, id); } catch (e) { return res.status(e.status || 500).json({ error: e.message }); } }
    else if (b.action === 'discard') {
      const it = await updateItem(id, i => { if (i.status === 'pending') { i.status = 'discarded'; i.doneAt = new Date().toISOString(); } });
      if (!it) return res.status(404).json({ error: 'That tender is no longer in the list.' });
    } else if (b.action === 'undo') {
      let err = null;
      const it = await updateItem(id, async i => {
        if (i.status === 'discarded') { i.status = 'pending'; delete i.doneAt; }
        else if (i.status === 'kept') {
          if (!i.created) { err = { status: 409, message: 'That keep only updated a project that already existed, so it cannot be taken back here.' }; return; }
          try { await removeKept(req.user, i.projectId, i.taskId); } catch (e) { err = { status: 403, message: e.message }; return; }
          i.status = 'pending'; i.projectId = ''; i.taskId = ''; i.created = false; delete i.doneAt;
        }
      });
      if (!it) return res.status(404).json({ error: 'That tender is no longer in the list.' });
      if (err) return res.status(err.status).json({ error: err.message });
    } else return res.status(400).json({ error: 'Unknown action.' });
    return res.status(200).json({ ok: true, items: await withExists(req.user, await listInbox()) });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}

async function keep(user, id) {
  let fail = null;
  const it = await updateItem(id, async i => {
    if (i.status !== 'pending') { fail = { status: 409, message: 'That tender was already handled.' }; return; }
    try {
      const r = await storeTender(user, i.tender, i.name);
      i.status = 'kept'; i.doneAt = new Date().toISOString(); i.projectId = r.id; i.taskId = r.taskId || ''; i.created = !!r.created;
    } catch (e) { fail = { status: 403, message: e.message }; }
  });
  if (!it) throw Object.assign(new Error('That tender is no longer in the list.'), { status: 404 });
  if (fail) throw Object.assign(new Error(fail.message), { status: fail.status });
  return it;
}

// Mark the ones whose bid number is already a project, so a duplicate is easy to spot.
async function withExists(user, items) {
  const doc = filterDoc(await readRow('main', {}), user);
  const bids = new Set((doc.projects || []).map(p => lc(p.tender && p.tender.bidNo)).filter(Boolean));
  return items.map(i => ({ ...i, exists: i.status === 'pending' && !!lc(i.tender && i.tender.bidNo) && bids.has(lc(i.tender.bidNo)) }));
}
