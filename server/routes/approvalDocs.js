// "Other" follow-up chain: you say what you want to get (ISO 27001, a trademark, a shop licence…) and the AI lists
// the documents and steps India asks for it. The browser turns that into the chain's follow-ups.
//   POST /api/approval-docs { what, authority?, title? } → { authority, summary, documents:[{name,note}], steps:[string] }
import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';

const t = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

export const DOCS_TOOL = {
  name: 'list_requirements',
  description: 'List what is needed in India to obtain this certificate, registration, licence or approval.',
  input_schema: {
    type: 'object',
    properties: {
      authority: { type: 'string', description: 'The office, board or portal that grants it in India' },
      summary: { type: 'string', description: 'One or two plain sentences on how it is obtained and roughly how long it takes' },
      documents: { type: 'array', description: 'Documents / papers to arrange, most important first (at most 15)', items: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string', description: 'Short hint, e.g. who issues it' } }, required: ['name'] } },
      steps: { type: 'array', description: 'The actions after the papers are ready, in order, such as filing online, paying the fee, replying to a query, collecting the certificate (at most 8)', items: { type: 'string' } },
    },
    required: ['documents'],
  },
};

export const DOCS_SYSTEM = `You help a small Indian software company (Chhattisgarh) get registrations, certificates, licences and approvals.
Given what it wants, list the documents the Indian authority normally asks for, and the main steps after that. Be practical and specific to India (PAN, GST, Udyam, DSC, MCA, state portals and so on), not a generic checklist.
Do not state fee amounts or timelines you are not sure of, and do not invent form numbers. If the requirements depend on the case, name the common case. Call list_requirements.`;

export function cleanRequirements(o) {
  const x = o && typeof o === 'object' ? o : {};
  const seen = new Set();
  const documents = (Array.isArray(x.documents) ? x.documents : []).map(d => (typeof d === 'string' ? { name: d } : d)).filter(d => d && typeof d === 'object')
    .map(d => ({ name: t(d.name, 160), note: t(d.note, 200) })).filter(d => d.name && !seen.has(d.name.toLowerCase()) && seen.add(d.name.toLowerCase())).slice(0, 20);
  const steps = (Array.isArray(x.steps) ? x.steps : []).map(v => t(typeof v === 'object' && v ? v.text : v, 200)).filter(Boolean).slice(0, 10);
  return { authority: t(x.authority, 120), summary: t(x.summary, 400), documents, steps };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;
  if (req.user.perms.people !== 'edit') return res.status(403).json({ error: 'Only managers can start follow-up chains.' });
  const b = req.body || {};
  const what = t(b.what, 160);
  if (!what) return res.status(400).json({ error: 'Write what you want to get first, e.g. “ISO 27001 certificate”.' });
  try {
    const out = await callLLM(DOCS_SYSTEM, `We want to get: ${what}.${b.authority ? ' Office: ' + t(b.authority, 120) + '.' : ''}${b.title ? ' Our file is called: ' + t(b.title, 160) + '.' : ''}`, DOCS_TOOL);
    const r = cleanRequirements(out);
    if (!r.documents.length && !r.steps.length) return res.status(422).json({ error: 'The AI did not return anything useful. Try wording it differently.' });
    return res.status(200).json(r);
  } catch (e) {
    return res.status(502).json({ error: 'The AI could not answer: ' + String(e.message || e).slice(0, 200) });
  }
}
