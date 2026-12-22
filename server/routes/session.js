// POST /api/session — trade a valid sign-in (Google token or an existing session) for a fresh 30-day session token.
import { requireGate, gateConfig } from '../gate.js';
import { signSession } from '../session.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;
  if (!gateConfig().enabled) return res.status(200).json({ session: null });
  return res.status(200).json({ session: signSession(req.user.email) });
}
