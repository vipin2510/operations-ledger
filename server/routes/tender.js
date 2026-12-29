// GeM tenders: upload the tender document (PDF or a photo of it) and the AI reads out what it asks for —
// who may bid (turnover, experience, company age, certificates), what is to be supplied, the papers to attach, the dates and fees.
//   POST /api/tender { name, mime, data: <base64> }  → { tender }   (the browser then saves it on the project)
import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';
import { cleanTender, CRITERIA_KINDS } from '../../shared/tender.js';

const MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
export const MAX_BASE64 = 18 * 1024 * 1024;      // ≈ 13 MB of file; the proxy allows 25 MB bodies

export const TENDER_TOOL = {
  name: 'record_tender',
  description: 'Record what this Indian government tender (GeM bid) asks of a bidder.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'What is being bought, in a few words' },
      bidNo: { type: 'string', description: 'Bid / tender number, e.g. GEM/2025/B/1234567' },
      department: { type: 'string', description: 'Buyer: ministry / department / organisation' },
      summary: { type: 'string', description: 'Two plain sentences: what the buyer wants and who can bid' },
      estimatedValue: { type: 'number', description: 'Estimated contract value in rupees as a plain number (e.g. 2500000 for 25 lakh), or 0 if the tender does not say' },
      closing: { type: 'string', description: 'Bid end date as YYYY-MM-DD, or empty' },
      criteria: {
        type: 'array', description: 'Every eligibility condition on the bidder or the product',
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: CRITERIA_KINDS, description: 'turnover = minimum annual turnover / net worth / financial standing; experience = past similar supply or years of experience; company_age = years since incorporation / registration; certification = ISO, STQC, BIS, OEM authorisation, MSME/Startup status, GeM seller rating etc.; technical = specification the product must meet; location = place / office / local-content rule; other' },
            short: { type: 'string', description: 'A badge label of at most 6 words with the number, e.g. "Turnover ₹1 Cr+", "Company 10+ yrs old", "3 similar orders"' },
            text: { type: 'string', description: 'The condition in plain words, with the exact figures, years and amounts as written' },
            mandatory: { type: 'boolean' },
          },
          required: ['kind', 'short', 'text'],
        },
      },
      items: { type: 'array', description: 'Goods or services to be supplied', items: { type: 'object', properties: { name: { type: 'string' }, quantity: { type: 'string' }, spec: { type: 'string', description: 'Key specification, short' } }, required: ['name'] } },
      documents: { type: 'array', description: 'Documents the bidder must upload or attach', items: { type: 'string' } },
      dates: { type: 'array', description: 'Key dates: bid end, opening, validity, delivery period', items: { type: 'object', properties: { label: { type: 'string' }, date: { type: 'string', description: 'Date as written (YYYY-MM-DD if clear) or a period such as "45 days"' } }, required: ['label', 'date'] } },
      fees: { type: 'array', description: 'Money terms: EMD, tender fee, estimated value, performance security, payment terms', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
    },
    required: ['criteria', 'items', 'documents'],
  },
};

export const TENDER_SYSTEM = `You read Indian government tender documents (GeM bids and similar) for a small software company and pull out what a bidder must satisfy.
Be exact: copy numbers, years and rupee amounts as the document states them (₹1 Cr, 10 years, 3 orders). Never invent a condition that is not in the document.
Split the eligibility into separate criteria, one per condition, and give each a short badge label. If the document does not say, leave it out. Keep every text short and plain. Call record_tender.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;
  const pj = req.user.perms && req.user.perms.projects;
  if (!pj || (pj.edit === 'none' && !pj.create)) return res.status(403).json({ error: 'You can’t change projects, so you can’t analyse a tender for one.' });
  const b = req.body || {};
  const mime = String(b.mime || '').toLowerCase();
  const data = String(b.data || '').replace(/^data:[^,]*,/, '');
  if (!MIMES.includes(mime)) return res.status(400).json({ error: 'Upload the tender as a PDF, or a PNG / JPG photo of it.' });
  if (!data) return res.status(400).json({ error: 'The file was empty.' });
  if (data.length > MAX_BASE64) return res.status(413).json({ error: 'That file is too big (limit about 13 MB). Upload only the pages with the eligibility and scope.' });
  try {
    const out = await callLLM(TENDER_SYSTEM, 'Here is the tender document. Extract what the bidder must satisfy and supply.', TENDER_TOOL, { mime, data, name: String(b.name || 'tender.pdf').slice(0, 120) });
    const t = cleanTender({ ...out, fileName: String(b.name || '').slice(0, 200), at: new Date().toISOString(), by: req.user.name || req.user.email });
    if (!t) return res.status(422).json({ error: 'I could not find any tender conditions in that file. Is it the tender / bid document?' });
    return res.status(200).json({ tender: t });
  } catch (e) {
    return res.status(502).json({ error: 'The AI could not read it: ' + String(e.message || e).slice(0, 200) });
  }
}
