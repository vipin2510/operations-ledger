// The signed-in person's own preferences.
//   GET  /api/prefs  → { dashView?, taskView?, shortcuts? }
//   POST /api/prefs  { any of those }  → merges, returns the saved result
import { requireGate } from '../gate.js';
import { loadPrefs, savePrefs } from '../prefs.js';

export default async function handler(req, res) {
  if (!(await requireGate(req, res))) return;
  const email = req.user.email;           // always the real signed-in account, even when an admin is viewing "as developer"
  try {
    if (req.method === 'GET') return res.status(200).json(await loadPrefs(email));
    if (req.method === 'POST') return res.status(200).json(await savePrefs(email, req.body));
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
