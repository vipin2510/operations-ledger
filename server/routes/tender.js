// GeM tenders: upload the tender document (PDF or a photo of it) and the AI reads out what it asks for —
// who may bid (turnover, experience, company age, certificates), what is to be supplied, the papers to attach, the dates and fees.
//   POST /api/tender { name, mime, data: <base64> }  → { tender }   (the browser then saves it on the project)
import { createHash } from 'node:crypto';
import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';
import { cleanTender, CRITERIA_KINDS } from '../../shared/tender.js';
import { extractGemLinks, fetchAttachment } from '../tenderLinks.js';

const MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
export const net = { fetch: (...a) => globalThis.fetch(...a) };     // swapped out in tests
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
      dates: { type: 'array', description: 'Key dates: bid end, bid opening, offer validity, PRE-BID MEETING (date, time and venue in the label), technical clarification period, contract / delivery period', items: { type: 'object', properties: { label: { type: 'string' }, date: { type: 'string', description: 'Date as written (YYYY-MM-DD if clear) or a period such as "45 days"' } }, required: ['label', 'date'] } },
      info: { type: 'array', description: 'Buyer & terms worth knowing: contract period, evaluation method (QCBS weightage and marks), type of bid, MII compliance, MSE / startup relaxation, buyer / HOD e-mail ids, consignee and delivery address, beneficiary, pre-bid meeting venue, option clause', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
      fees: { type: 'array', description: 'Money terms: EMD, tender fee, estimated value, performance security, payment terms', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
    },
    required: ['criteria', 'items', 'documents'],
  },
};

export const TENDER_SYSTEM = `You read Indian government tender documents (GeM bids and similar) for a small software company and pull out what a bidder must satisfy.
Be exact: copy numbers, years and rupee amounts as the document states them (₹1 Cr, 10 years, 3 orders). Never invent a condition that is not in the document.
Split the eligibility into separate criteria, one per condition, and give each a short badge label. If the document does not say, leave it out. Keep every text short and plain. Call record_tender.`;

export const ATTACH_TOOL = {
  name: 'record_attachment',
  description: 'Record what this document attached to a tender asks of the winning bidder.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['scope', 'specification', 'atc', 'other'], description: 'scope = Scope of Work; specification = detailed technical / premise / hardware / software / training specifications; atc = the buyer\'s additional terms and conditions' },
      title: { type: 'string', description: 'What this document is, in a few words' },
      summary: { type: 'string', description: 'Three plain sentences: what work is to be done and what the winner must deliver' },
      deliverables: { type: 'array', items: { type: 'string' }, description: 'Each thing to be delivered or done, with quantities and numbers (e.g. "Smart class lab at 12 schools", "20 trainers for 10 days")' },
      penalties: { type: 'array', items: { type: 'string' }, description: 'Penalties, liquidated damages, SLA breaches, security deposit, blacklisting conditions' },
      schedule: { type: 'array', description: 'Delivery, installation, training, warranty or maintenance timelines', items: { type: 'object', properties: { label: { type: 'string' }, when: { type: 'string' } }, required: ['label', 'when'] } },
      conditions: { type: 'array', items: { type: 'string' }, description: 'Other terms the bidder must accept: payment terms, site conditions, who provides what, eligibility or experience asked here' },
    },
    required: ['kind', 'summary', 'deliverables'],
  },
};
export const ATTACH_SYSTEM = `You read one document attached to an Indian government GeM tender (Scope of Work, specifications, or the buyer's additional terms) for a small software company deciding whether and how to bid.
Pull out exactly what the winning bidder must do and deliver, with every number, quantity, place, period and amount as written. Never invent anything that is not in the document. Keep each point short and plain. Call record_attachment.`;

// Read the linked documents (at most three at a time) and say which could not be fetched.
async function readAttachments(pdfBuffer, fetchImpl, onStep = () => {}) {
  const urls = extractGemLinks(pdfBuffer);
  onStep('found', urls.length, 0);
  let finished = 0;
  const out = new Array(urls.length);
  const same = new Set();      // GeM often links one bundle under several names — read each distinct file once
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const i = next++; const url = urls[i];
      onStep('reading', urls.length, finished);
      const got = await fetchAttachment(url, fetchImpl);
      if (!got.ok) { out[i] = { url, ok: false, error: got.error, title: decodeURIComponent(url.split('/').pop().split('?')[0] || 'document').slice(0, 80) }; continue; }
      const h = createHash('sha256').update(got.data).digest('hex');
      if (same.has(h)) continue;
      same.add(h);
      try {
        const r = await callLLM(ATTACH_SYSTEM, 'Here is the document. Extract what the bidder must do and deliver.', ATTACH_TOOL, { mime: 'application/pdf', data: got.data, name: url.split('/').pop().split('?')[0].slice(0, 100) || 'document.pdf' });
        out[i] = { ...r, url, ok: true };
      } catch (e) { out[i] = { url, ok: false, error: 'the AI could not read it: ' + String(e.message || e).slice(0, 80), title: 'document' }; }
    }
  };
  const run = async () => { try { await worker(); } finally { finished++; } };
  await Promise.all([0, 1, 2].slice(0, Math.max(1, Math.min(3, urls.length))).map(() => run()));
  return out.filter(Boolean);
}

// ── Background jobs: reading a tender takes a minute or two, so the upload returns at once with a job id and the work runs on.
//    The browser asks for the job's progress now and then. Jobs live in memory (a restart forgets running ones) for two hours.
const JOBS = new Map();
const JOB_TTL = 2 * 3600 * 1000;
const MAX_ACTIVE = 3;
const sweep = () => { const t = Date.now(); for (const [id, j] of JOBS) if (t - j.at > JOB_TTL) JOBS.delete(id); };
const view = j => ({ id: j.id, name: j.name, status: j.status, step: j.step, progress: j.progress, at: j.at, error: j.error, code: j.code, tender: j.status === 'done' ? j.tender : undefined });
export const jobPromise = id => (JOBS.get(id) || {}).done;
export const clearJobs = () => JOBS.clear();

async function runJob(job, { mime, data, name, who }) {
  const set = (step, progress) => { job.step = step; if (progress != null) job.progress = progress; };
  try {
    set('Reading the tender document…', 8);
    const out = await callLLM(TENDER_SYSTEM, 'Here is the tender document. Extract what the bidder must satisfy and supply.', TENDER_TOOL, { mime, data, name: name.slice(0, 120) });
    set('Looking for linked documents…', 40);
    let scope = [];
    if (mime === 'application/pdf') {
      try {
        scope = await readAttachments(Buffer.from(data, 'base64'), (...a) => net.fetch(...a), (what, total, done) => {
          if (what === 'found') set(total ? 'Found ' + total + ' linked document' + (total === 1 ? '' : 's') + '…' : 'No linked documents in this PDF.', 45);
          else set('Reading linked documents (' + Math.min(done + 1, total) + ' of ' + total + ')…', 45 + Math.round((done / Math.max(1, total)) * 50));
        });
      } catch { scope = []; }
    }
    const t = cleanTender({ ...out, scope, fileName: name.slice(0, 200), at: new Date().toISOString(), by: who });
    if (!t) { job.status = 'error'; job.code = 422; job.error = 'I could not find any tender conditions in that file. Is it the tender / bid document?'; return; }
    job.tender = t; job.status = 'done'; set('Done', 100);
  } catch (e) {
    job.status = 'error'; job.code = 502; job.error = 'The AI could not read it: ' + String(e.message || e).slice(0, 200);
  }
}

//   POST /api/tender { name, mime, data }  → 202 { job }        start reading in the background
//   GET  /api/tender?job=<id>             → { job }             progress, and the tender once done
//   GET  /api/tender                      → { jobs: [...] }     your recent jobs (so a reloaded page can pick them up again)
export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: 'Use POST or GET.' });
  if (!(await requireGate(req, res))) return;
  const pj = req.user.perms && req.user.perms.projects;
  if (!pj || (pj.edit === 'none' && !pj.create)) return res.status(403).json({ error: 'You can’t change projects, so you can’t analyse a tender for one.' });
  const owner = String(req.user.email || req.user.name || '').toLowerCase();
  sweep();
  if (req.method === 'GET') {
    const id = String((req.query && req.query.job) || '');
    if (id) { const j = JOBS.get(id); if (!j || j.owner !== owner) return res.status(404).json({ error: 'That tender job is gone (the server may have restarted). Upload the file again.' }); return res.status(200).json({ job: view(j) }); }
    return res.status(200).json({ jobs: [...JOBS.values()].filter(j => j.owner === owner).map(view) });
  }
  const b = req.body || {};
  const mime = String(b.mime || '').toLowerCase();
  const data = String(b.data || '').replace(/^data:[^,]*,/, '');
  if (!MIMES.includes(mime)) return res.status(400).json({ error: 'Upload the tender as a PDF, or a PNG / JPG photo of it.' });
  if (!data) return res.status(400).json({ error: 'The file was empty.' });
  if (data.length > MAX_BASE64) return res.status(413).json({ error: 'That file is too big (limit about 13 MB). Upload only the pages with the eligibility and scope.' });
  if ([...JOBS.values()].filter(j => j.owner === owner && j.status === 'running').length >= MAX_ACTIVE) return res.status(429).json({ error: 'Three tenders are already being read for you. Wait for one to finish.' });
  const job = { id: 'tj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), owner, name: String(b.name || 'tender.pdf').slice(0, 200), status: 'running', step: 'Starting…', progress: 2, at: Date.now() };
  JOBS.set(job.id, job);
  Object.defineProperty(job, 'done', { value: runJob(job, { mime, data, name: job.name, who: req.user.name || req.user.email }), enumerable: false });
  return res.status(202).json({ job: view(job) });
}
