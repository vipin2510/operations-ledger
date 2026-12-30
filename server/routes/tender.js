// GeM tenders: upload the tender document (PDF or a photo of it) and the AI reads out what it asks for —
// who may bid (turnover, experience, company age, certificates), what is to be supplied, the papers to attach, the dates and fees.
//   POST /api/tender { name, mime, data: <base64> }  → { tender }   (the browser then saves it on the project)
import { createHash } from 'node:crypto';
import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';
import { cleanTender, CRITERIA_KINDS } from '../../shared/tender.js';
import { extractGemLinks, fetchAttachment, allowedUrl, MAX_ATTACHMENTS } from '../tenderLinks.js';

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
      estimatedValue: { type: 'number', description: 'Estimated cost / contract value of the whole tender in rupees as a plain number (e.g. 11370000 for Rs. 1,13,70,000), or 0 if this document does not say' },
      closing: { type: 'string', description: 'Last date for bid submission as YYYY-MM-DD if this document states one, else empty' },
      contacts: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] }, description: 'Facts worth keeping that are not delivery work: estimated cost, bank details for EMD, number of sites, contact person, address' },
      deliverables: { type: 'array', items: { type: 'string' }, description: 'Each thing to be delivered or done, with quantities and numbers (e.g. "Smart class lab at 12 schools", "20 trainers for 10 days")' },
      penalties: { type: 'array', items: { type: 'string' }, description: 'Penalties, liquidated damages, SLA breaches, security deposit, blacklisting conditions' },
      schedule: { type: 'array', description: 'Delivery, installation, training, warranty or maintenance timelines', items: { type: 'object', properties: { label: { type: 'string' }, when: { type: 'string' } }, required: ['label', 'when'] } },
      terms: { type: 'array', description: 'Commercial and procedural terms stated here, each as label + value: security deposit / performance guarantee, payment terms, warranty, delivery period, selection method (QCBS weights), pre-bid meeting and who must sign, experience and registration-age requirements as worded, quantity if given', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
      eligibility: { type: 'object', description: 'Who may bid, split by who must satisfy it. vendor = the bidder / dealer; oem = the manufacturer; either = the document says "bidder or OEM" or "OEM/bidder" without saying which', properties: {
        vendor: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } },
        oem: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } },
        either: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } } } },
      marks: { type: 'array', description: 'The technical / quality marking scheme: each parameter with its maximum marks and what earns them', items: { type: 'object', properties: { parameter: { type: 'string' }, marks: { type: 'string' }, note: { type: 'string' } }, required: ['parameter', 'marks'] } },
      conditions: { type: 'array', items: { type: 'string' }, description: 'Other terms the bidder must accept: payment terms, site conditions, who provides what, eligibility or experience asked here' },
    },
    required: ['kind', 'summary', 'deliverables'],
  },
};
export const ATTACH_SYSTEM = `You read one document attached to an Indian government GeM tender (Scope of Work, specifications, or the buyer's additional terms) for a small company deciding whether and how to bid.
Pull out exactly what the winning bidder must do and deliver, with every number, quantity, place, period and amount as written. Never invent anything that is not in the document.
Be exhaustive about WHO MAY BID: go through the whole document and list every eligibility condition, one line each — the bidder's turnover, experience, years of registration, registrations and tax papers, affidavits, the pre-bid / annexure requirements, and separately every condition on the OEM (turnover, manufacturing, BIS / ISO / RoHS / CE / EDLA and other certificates, warranty undertaking, product life, local content). If a condition says "bidder or OEM" or "OEM/bidder" without saying which, put it under either. Also list the full marking scheme (each parameter and its marks, including experience, presentation and pre-bid marks). Keep each point short and plain. Call record_attachment.`;

const CRIT_ARR = { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } };
export const ELIG_TOOL = {
  name: 'record_eligibility',
  description: 'Every eligibility condition in this tender document, by who must satisfy it, and the marking scheme.',
  input_schema: { type: 'object', properties: { vendor: CRIT_ARR, oem: CRIT_ARR, either: CRIT_ARR,
    marks: { type: 'array', items: { type: 'object', properties: { parameter: { type: 'string' }, marks: { type: 'string' }, note: { type: 'string' } }, required: ['parameter', 'marks'] } } }, required: ['vendor', 'oem', 'either'] },
};
export const ELIG_SYSTEM = `You read an Indian government tender document and list ONLY who may bid, as completely as possible — nothing is to be skipped.
Go through the document from the first page to the last and give one line per condition under: vendor (the bidder / dealer / service provider), oem (the manufacturer: turnover, manufacturing in India, every certificate such as BIS, RoHS, CE, CB, FCC, Energy Star, ISO 9001 / 14001 / 27001 / 45001 / 50001, EDLA, software and warranty undertakings, product life, local content, its own affidavits), or either (wording such as "bidder or OEM" or "OEM/bidder" that does not say which must comply, for example years of registration, years of experience, ISO certificates, financial standing).
Include the bidder's registrations, tax and ITR papers, affidavits and stamp-paper requirements, pre-bid or annexure signatures, EMD exemptions and security deposit. Copy numbers, years, percentages and rupee amounts exactly; do not invent. Also give the full marking scheme. Call record_eligibility.`;

export const BRIEF_TOOL = {
  name: 'record_brief',
  description: 'The one-page brief of this tender for a company deciding whether to bid.',
  input_schema: {
    type: 'object',
    properties: {
      category: { type: 'string', enum: ['ai', 'non_ai', 'work_order'], description: 'ai = the bid is for AI / machine-learning / analytics / computer-vision / chatbot / data-science software or services; work_order = a works or service contract executed on site (civil work, installation, maintenance, manpower, repair); non_ai = everything else (supply of goods, hardware, furniture, ordinary IT)' },
      country: { type: 'string', description: 'Country of the buyer, normally India' },
      state: { type: 'string', description: 'State or union territory of the buyer / delivery location, e.g. Chhattisgarh' },
      sector: { type: 'string', description: 'The kind of department in one or two words: Forest, Railway, Health, Education, Tribal welfare, Police, Municipal, Power, Defence, Water, Agriculture …' },
      mustHave: { type: 'array', items: { type: 'string' }, description: 'The short must-have list a bidder cannot skip, each in a few words: registrations, certificates (ISO 9001), authorisation (OEM / MAF), affidavits, EMD, local-content / MSE rules' },
      benchmarks: { type: 'array', description: 'The numbers to meet or beat, as label and value: minimum turnover, years of experience, similar orders needed, registration age, marks cut-off, minimum product specs (panel size, warranty years), delivery days', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
      otherTerms: { type: 'array', items: { type: 'string' }, description: 'The remaining terms in one short line each: payment terms, penalties / liquidated damages, security deposit or performance guarantee, warranty, delivery schedule, pre-bid meeting, buyer-specific conditions' },
      overview: { type: 'string', description: 'What the bid is in two plain sentences: what is to be supplied or done, where, how many sites, for whom, and any training or warranty' },
      keyFacts: { type: 'array', description: 'Buyer, last date and time, any corrigendum, estimated value (with value per site if sites are known), EMD (the exact EMD amount from the EMD detail — it is NOT the estimated value) and who is exempt, delivery period and warranty, selection method (QCBS weights, minimum technical marks), security deposit', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
      eligibility: { type: 'object', description: 'Every eligibility condition, once, under who must satisfy it', properties: {
        vendor: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } },
        oem: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } },
        either: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, requirement: { type: 'string' } }, required: ['criterion', 'requirement'] } } } },
      marks: { type: 'array', description: 'Marking scheme with maximum marks per parameter and what earns them; include the pre-bid / presentation marks', items: { type: 'object', properties: { parameter: { type: 'string' }, marks: { type: 'string' }, note: { type: 'string' } }, required: ['parameter', 'marks'] } },
      conflicts: { type: 'array', description: 'Places where the bid page and the linked documents (or two linked documents) disagree, or where the wording is unclear about who must comply. Say exactly what each source says', items: { type: 'object', properties: { topic: { type: 'string' }, detail: { type: 'string' } }, required: ['topic', 'detail'] } },
      missing: { type: 'array', items: { type: 'string' }, description: 'Things a bidder needs but the documents do not state (for example the quantity of each item, whether sub-contracting is allowed)' },
      nextSteps: { type: 'array', items: { type: 'string' }, description: 'What to clarify with the buyer in writing, or check, before spending on EMD and affidavits' },
    },
    required: ['overview', 'keyFacts', 'eligibility'],
  },
};
export const BRIEF_SYSTEM = `You prepare the one-page brief of an Indian government GeM tender for a small company deciding whether to bid.
You are given what was read from the GeM bid page and from each linked document (scope of work, tender document, specifications, buyer's terms), as JSON.
Use only that material; copy numbers, dates, percentages and rupee amounts exactly. Never join two figures: the EMD amount is the one given under the fees / EMD detail, and the estimated value is a different, larger figure.
Classify the tender (category, country, state, sector) from the buyer, the items and the work, and fill mustHave, benchmarks and otherTerms as short crisp lines for a one-row comparison sheet.
Include every eligibility condition any source gives — do not shorten the list — and the full marking scheme. Put each eligibility condition once under vendor (the bidder), oem (the manufacturer) or either (the document says "bidder or OEM" / "OEM/bidder" without saying which).
Be especially careful to list in conflicts every disagreement between sources (security deposit, payment terms, years of experience, registration age, who must comply) and, in missing, what the documents do not say (quantities, sub-contracting). Keep every line short and plain. Call record_brief.`;

// Read the linked documents (at most three at a time) and say which could not be fetched.
async function readAttachments(pdfBuffer, fetchImpl, onStep = () => {}, extraUrls = []) {
  const urls = [...new Set([...extractGemLinks(pdfBuffer), ...extraUrls.filter(u => allowedUrl(u))])].slice(0, MAX_ATTACHMENTS);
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
      const h = createHash('sha256').update(got.data || got.text).digest('hex');
      if (same.has(h)) continue;
      same.add(h);
      if (got.text) {      // a web page of terms (the bid's own SLA page): read as text
        try {
          const r = await callLLM(ATTACH_SYSTEM, 'Here is the text of a page linked from the bid (its terms page, the product catalogue with the minimum specifications, or the bill of quantities spreadsheet with items, quantities and units). Extract what the bidder must do and deliver, the payment terms, any penalties, and the minimum specifications / benchmarks.\n\n' + got.text, ATTACH_TOOL);
          out[i] = { ...r, url, ok: true, kind: r.kind || 'atc', title: r.title || (/showCatalogue/i.test(url) ? 'Product catalogue — minimum specifications' : /\.xlsx/i.test(url) ? 'Bill of quantities (BOQ)' : 'Bid terms page (GeM)') };
        } catch (e) { out[i] = { url, ok: false, error: 'the AI could not read it: ' + String(e.message || e).slice(0, 80), title: 'Bid terms page' }; }
        continue;
      }
      try {
        const r = await callLLM(ATTACH_SYSTEM, 'Here is the document. Extract what the bidder must do and deliver.', ATTACH_TOOL, { mime: 'application/pdf', data: got.data, name: url.split('/').pop().split('?')[0].slice(0, 100) || 'document.pdf' });
        // A second, narrower pass: the first one summarises; this one goes through the whole document for who may bid.
        try {
          const e = await callLLM(ELIG_SYSTEM, 'Here is the tender document. List every eligibility condition by who must satisfy it, and the marking scheme.', ELIG_TOOL, { mime: 'application/pdf', data: got.data, name: url.split('/').pop().split('?')[0].slice(0, 100) || 'document.pdf' });
          const more = (a, b) => { const seen = new Set((a || []).map(x => String(x.criterion).toLowerCase())); return [...(a || []), ...(b || []).filter(x => x && !seen.has(String(x.criterion).toLowerCase()))]; };
          const had = r.eligibility || {};
          r.eligibility = { vendor: more(e.vendor, had.vendor), oem: more(e.oem, had.oem), either: more(e.either, had.either) };
          if (Array.isArray(e.marks) && e.marks.length) r.marks = e.marks;
        } catch { /* the first pass stands */ }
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

export async function runJob(job, { mime, data, name, who, extraUrls = [] }) {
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
        }, extraUrls);
      } catch { scope = []; }
    }
    // The linked documents often hold what the bid page lacks (the estimated cost, a clearer closing date, the buyer's contacts).
    const okDocs = scope.filter(a => a.ok);
    const estimatedValue = Number(out.estimatedValue) > 0 ? out.estimatedValue : (okDocs.map(a => Number(a.estimatedValue) || 0).find(v => v > 0) || 0);
    const closing = /^\d{4}-\d{2}-\d{2}$/.test(String(out.closing || '')) ? out.closing : ((okDocs.map(a => a.closing).find(c => /^\d{4}-\d{2}-\d{2}$/.test(String(c || '')))) || '');
    const info = [...(Array.isArray(out.info) ? out.info : [])];
    const have = new Set(info.map(x => String((x && x.label) || '').toLowerCase()));
    for (const a of okDocs) for (const c of (Array.isArray(a.contacts) ? a.contacts : [])) if (c && c.label && !have.has(String(c.label).toLowerCase())) { have.add(String(c.label).toLowerCase()); info.push(c); }
    // One last pass, on text only: put everything together into the one-page brief (and catch where the sources disagree).
    let brief = null;
    try {
      set('Putting the brief together…', 96);
      const slim = a => ({ title: a.title, kind: a.kind, summary: a.summary, deliverables: a.deliverables, penalties: a.penalties, schedule: a.schedule, conditions: a.conditions, terms: a.terms, eligibility: a.eligibility, marks: a.marks, estimatedValue: a.estimatedValue, closing: a.closing, contacts: a.contacts });
      const input = JSON.stringify({ bidPage: { title: out.title, bidNo: out.bidNo, department: out.department, summary: out.summary, closing, estimatedValue, criteria: out.criteria, items: out.items, documents: out.documents, dates: out.dates, fees: out.fees, info }, linkedDocuments: okDocs.map(slim) }).slice(0, 90000);
      brief = await callLLM(BRIEF_SYSTEM, 'Here is what was read from the tender. Write the brief.\n' + input, BRIEF_TOOL);
    } catch { brief = null; }
    const t = cleanTender({ ...out, brief, estimatedValue, closing, info, title: out.title || (okDocs[0] && okDocs[0].title) || '', summary: out.summary || (okDocs[0] && okDocs[0].summary) || '', scope, fileName: name.slice(0, 200), at: new Date().toISOString(), by: who,
      category: (brief && brief.category) || out.category, country: (brief && brief.country) || out.country, state: (brief && brief.state) || out.state, sector: (brief && brief.sector) || out.sector,
      pdfUrl: extraUrls[0] || '', links: extraUrls.slice(0, 12).map((u, i) => ({ label: i === 0 ? 'Bid document' : 'Linked document ' + i, url: u })) });
    if (!t) { job.status = 'error'; job.code = 422; job.error = 'I could not find any tender conditions in that file. Is it the tender / bid document?'; return; }
    job.tender = t; job.status = 'done'; set('Done', 100);
  } catch (e) {
    job.status = 'error'; job.code = 502; job.error = 'The AI could not read it: ' + String(e.message || e).slice(0, 200);
  }
}

// Read a tender from direct web addresses of its PDFs (used by the Claude connector): the first one that is a PDF is the bid document,
// every address is read as a linked document too. → { ok:true, tender } | { ok:false, error }
export async function tenderFromUrls(urls, who) {
  const list = [...new Set((Array.isArray(urls) ? urls : []).map(u => String(u || '').trim()).filter(Boolean))].slice(0, MAX_ATTACHMENTS);
  const bad = list.find(u => !allowedUrl(u));
  if (!list.length) return { ok: false, error: 'Give at least one tender PDF address.' };
  if (bad) return { ok: false, error: 'Only https addresses on gem.gov.in can be read (not ' + bad.slice(0, 80) + ').' };
  let main = null; const errors = [];
  for (const u of list) {
    const got = await fetchAttachment(u, (...a) => net.fetch(...a));
    if (got.ok && got.data) { main = got; break; }
    errors.push(u.slice(0, 70) + ' — ' + (got.error || 'not a PDF'));
  }
  if (!main) return { ok: false, error: 'Could not download any of the PDFs: ' + errors.slice(0, 3).join('; ') + '. GeM’s website blocks automatic downloads at times (it protects itself with a CAPTCHA) and ledgeop does not get around that. Ask the person to attach the tender PDF(s) in this chat (or download and upload them), read them yourself and send the details with add_tender_project.' };
  const job = { id: 'mcp', status: 'running', step: '', progress: 0 };
  await runJob(job, { mime: 'application/pdf', data: main.data, name: decodeURIComponent((list[0].split('/').pop() || 'tender.pdf').split('?')[0]).slice(0, 120) || 'tender.pdf', who, extraUrls: list });
  return job.status === 'done' ? { ok: true, tender: job.tender, pdf: main.data } : { ok: false, error: job.error || 'Could not read the tender.' };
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
