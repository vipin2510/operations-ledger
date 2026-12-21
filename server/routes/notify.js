// Operations Ledger — task-assignment notifier (feature 4).
// POST /api/notify { type:'task_assigned', task:{...} }
// Forwards the payload to TASK_WEBHOOK_URL (the "other website endpoint").
// No-op (200 ok:false) when the webhook isn't configured yet.
//
// Env: TASK_WEBHOOK_URL (optional), TASK_WEBHOOK_AUTH (optional — sent as Authorization header).


import { requireGate } from '../gate.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;
  const url = process.env.TASK_WEBHOOK_URL;
  if (!url) return res.status(200).json({ ok: false, skipped: 'TASK_WEBHOOK_URL not configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }

  const headers = { 'content-type': 'application/json' };
  if (process.env.TASK_WEBHOOK_AUTH) headers['authorization'] = process.env.TASK_WEBHOOK_AUTH;

  try {
    const r = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'operations-ledger', sent_at: new Date().toISOString(), ...body }),
    });
    return res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status });
  } catch (e) {
    return res.status(502).json({ ok: false, error: e.message });
  }
}
