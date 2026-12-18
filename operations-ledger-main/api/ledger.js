// Operations Ledger — data endpoint (Supabase, server-side service role).
//
//   GET  /api/ledger            → { data: [ ...projects ] }
//   POST /api/ledger  { data }  → upserts the whole projects array
//
// The whole ledger is stored as one jsonb row (public.ops_ledger, id='main'),
// mirroring the client's in-memory array. The service-role key lives only here
// (Vercel env), never in the browser.
//
// Env vars (Vercel → Project → Settings → Environment Variables):
//   SUPABASE_URL                — e.g. https://fvdhmqukkhbfawmtilme.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY   — server-only service role key

import { requireGate } from './_google.js';

export const config = { maxDuration: 15 };

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TABLE = 'ops_ledger';
const ROW = 'main';

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return res.status(500).json({ error: 'Supabase is not configured on the server (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).' });
  }
  const base = `${SUPABASE_URL}/rest/v1/${TABLE}`;
  const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'content-type': 'application/json' };

  try {
    if (req.method === 'GET') {
      const r = await fetch(`${base}?id=eq.${ROW}&select=data`, { headers });
      if (!r.ok) { const d = await r.text().catch(() => ''); return res.status(502).json({ error: `DB ${r.status} ${d.slice(0, 200)}` }); }
      const rows = await r.json();
      const data = (Array.isArray(rows) && rows[0] && rows[0].data != null) ? rows[0].data : {};
      return res.status(200).json({ data });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
      const data = body ? body.data : undefined;
      if (data == null || typeof data !== 'object') return res.status(400).json({ error: 'Expected { data: ... }.' });
      if (JSON.stringify(data).length > 4000000) return res.status(413).json({ error: 'Payload too large.' });

      const r = await fetch(base, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ id: ROW, data, updated_at: new Date().toISOString() }),
      });
      if (!r.ok) { const d = await r.text().catch(() => ''); return res.status(502).json({ error: `DB ${r.status} ${d.slice(0, 200)}` }); }
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
