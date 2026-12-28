// Storage for the ledger document ('main') and the access list ('access').
// Supabase (one jsonb row per id). SUPABASE_SCHEMA picks the Postgres schema (default 'public' → table ops_ledger;
// e.g. 'ledgeop' → table ledger_docs, see db/0003_ledger_docs.sql). Local dev without Supabase configured:
// JSON files in server/.data/ — never used on Vercel or when NODE_ENV=production.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const schema = () => process.env.SUPABASE_SCHEMA || 'public';
const table = () => process.env.SUPABASE_TABLE || (schema() === 'public' ? 'ops_ledger' : 'ledger_docs');
const dir = process.env.LOCAL_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '.data');      // LOCAL_DATA_DIR: try things locally without touching server/.data

const cfg = () => ({ url: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''), key: process.env.SUPABASE_SERVICE_ROLE_KEY });
export const usingSupabase = () => { const c = cfg(); return !!(c.url && c.key); };
const localAllowed = () => !usingSupabase() && process.env.NODE_ENV !== 'production' && !process.env.VERCEL;

export class StoreError extends Error {}

export async function readRow(id, fallback) {
  if (usingSupabase()) {
    const { url, key } = cfg();
    const r = await fetch(`${url}/rest/v1/${table()}?id=eq.${encodeURIComponent(id)}&select=data`, { headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': schema() } });
    if (!r.ok) throw new StoreError(`DB ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] && rows[0].data != null ? rows[0].data : fallback;
  }
  if (!localAllowed()) throw new StoreError('Supabase is not configured on the server (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  try { return JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); } catch { return fallback; }
}

export async function writeRow(id, data) {
  if (usingSupabase()) {
    const { url, key } = cfg();
    const r = await fetch(`${url}/rest/v1/${table()}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Profile': schema(), 'content-type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id, data, updated_at: new Date().toISOString() }),
    });
    if (!r.ok) throw new StoreError(`DB ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
    return;
  }
  if (!localAllowed()) throw new StoreError('Supabase is not configured on the server (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(data));
}

// Writes to one row are serialised so two quick saves can't interleave their read-modify-write.
const chains = new Map();
export function withLock(id, fn) {
  const prev = chains.get(id) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  chains.set(id, next);
  return next;
}
