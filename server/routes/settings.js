// Admin-only AI settings.
//   GET  /api/settings          → provider, model names, which keys exist (never the keys)
//   POST /api/settings          → { provider?, models?:{gemini,…}, keys?:{gemini:'new key' | null (clear)} }
//   POST /api/settings?test=1   → sends "hi" through the configured model and returns its reply or the error
import { requireGate } from '../gate.js';
import { publicSettings, saveSettings } from '../settings.js';
import { callLLM } from './voice.js';

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  if (!req.user.perms.users) return res.status(403).json({ error: 'Only an admin can change AI settings.' });
  try {
    if (req.method === 'GET') return res.status(200).json(await publicSettings());
    if (req.method === 'POST' && req.query && req.query.test) {
      const tool = { name: 'respond', description: 'Reply to the user.', input_schema: { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] } };
      const t = Date.now();
      try {
        const out = await callLLM('Reply with one short friendly sentence by calling respond.', [{ role: 'user', content: 'hi' }], tool);
        return res.status(200).json({ ok: true, reply: String((out && out.reply) || '').slice(0, 300), ms: Date.now() - t });
      } catch (e) { return res.status(200).json({ ok: false, error: String(e.message || e).slice(0, 400) }); }
    }
    if (req.method === 'POST') {
      await saveSettings(req.body);
      return res.status(200).json({ ok: true, ...(await publicSettings()) });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
