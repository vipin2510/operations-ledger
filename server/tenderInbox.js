// Tenders that came in through the Claude connector wait here, in their own database row, until a person keeps or discards each one
// on the GeM Tenders review sheet. Nothing is added to the projects until it is kept, and a keep or discard can be undone.
import { readRow, writeRow, withLock } from './store.js';

const ROW = 'tender_inbox';
const KEEP_MS = 14 * 24 * 3600 * 1000;     // kept / discarded entries stay listed (so they can be undone) for two weeks
const MAX_ITEMS = 300;
const newId = () => 'ti_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// The tender PDF that ledgeop downloaded (kept so the review sheet can show it beside the list; GeM itself does not allow being shown inside another site).
const MAX_PDF_B64 = 12 * 1024 * 1024;
export const savePdf = (id, b64) => (typeof b64 === 'string' && b64 && b64.length <= MAX_PDF_B64 ? writeRow('tpdf_' + id, { data: b64 }).then(() => true) : Promise.resolve(false));
export async function readPdf(id) { const r = await readRow('tpdf_' + String(id).replace(/[^a-z0-9_]/gi, ''), {}); return r && typeof r.data === 'string' && r.data ? Buffer.from(r.data, 'base64') : null; }

const prune = (items, now = Date.now()) => items
  .filter(i => i.status === 'pending' || now - new Date(i.doneAt || i.at).getTime() < KEEP_MS)
  .slice(-MAX_ITEMS);

export async function listInbox() {
  const row = await readRow(ROW, { items: [] });
  return prune(Array.isArray(row && row.items) ? row.items : []);
}

// Add a tender for review (a pending one with the same bid number is replaced, not doubled).
export async function stageTender({ by, byName, name, tender, pdf }) {
  return withLock(ROW, async () => {
    const items = await listInbox();
    const bid = String((tender && tender.bidNo) || '').trim().toLowerCase();
    const at = new Date().toISOString();
    const had = bid && items.find(i => i.status === 'pending' && String(i.tender && i.tender.bidNo || '').trim().toLowerCase() === bid);
    let item;
    if (had) { Object.assign(had, { by, byName, name, tender, at }); item = had; }
    else { item = { id: newId(), status: 'pending', at, by, byName, name, tender, projectId: '', taskId: '', created: false }; items.push(item); }
    if (pdf && await savePdf(item.id, pdf)) item.hasPdf = true;
    await writeRow(ROW, { items });
    return { id: item.id, replaced: !!had, pending: items.filter(i => i.status === 'pending').length };
  });
}

// Change one entry (status, ids of what a keep created …). Returns the entry, or null when it is gone.
export async function updateItem(id, fn) {
  return withLock(ROW, async () => {
    const items = await listInbox();
    const it = items.find(i => i.id === id);
    if (!it) return null;
    await fn(it);
    await writeRow(ROW, { items });
    return it;
  });
}
