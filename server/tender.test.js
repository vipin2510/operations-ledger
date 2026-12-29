import { describe, it, expect, vi, beforeEach } from 'vitest';

let USER = { email: 'm@x.com', name: 'Mina', perms: { projects: { edit: 'all', create: true }, people: 'edit' } };
vi.mock('./gate.js', () => ({ requireGate: async req => { req.user = USER; return true; } }));
let LLM = null; const calls = [];
vi.mock('./routes/voice.js', () => ({ callLLM: async (...a) => { calls.push(a); return typeof LLM === 'function' ? LLM(...a) : LLM; } }));
const { default: tenderRaw, jobPromise, clearJobs } = await import('./routes/tender.js');
const { default: docs, cleanRequirements } = await import('./routes/approvalDocs.js');
const { cleanTender } = await import('../shared/tender.js');
const { applyPatch } = await import('./access.js');

const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
// The tender is read as a background job; this drives it to the end and answers in the old one-shot shape.
const tender = async (req, r) => {
  const a = res(); await tenderRaw(req, a);
  if (a.code !== 202) { r.code = a.code; r.body = a.body; return; }
  await jobPromise(a.body.job.id);
  const g = res(); await tenderRaw({ method: 'GET', query: { job: a.body.job.id } }, g);
  const j = g.body.job;
  r.code = j.status === 'done' ? 200 : j.code; r.body = j.status === 'done' ? { tender: j.tender } : { error: j.error };
};
beforeEach(() => { clearJobs(); calls.length = 0; USER = { email: 'm@x.com', name: 'Mina', perms: { projects: { edit: 'all', create: true }, people: 'edit' } }; });

describe('tender analysis', () => {
  it('reads a PDF and returns cleaned criteria, items and documents', async () => {
    LLM = { title: 'Laptops', bidNo: 'GEM/2026/B/1', criteria: [{ kind: 'turnover', short: 'Turnover ₹1 Cr+', text: 'Average annual turnover of at least ₹1 Crore in last 3 years' }, { kind: 'bogus', short: '', text: 'Company must be 10 years old' }, { kind: 'x' }],
      items: [{ name: 'Laptop', quantity: '20' }, { name: '' }], documents: ['PAN', '  ', 'GST'], closing: 'soon', dates: [{ label: 'Bid end', date: '2027-01-10' }], fees: [{ label: 'EMD', value: '₹50,000' }] };
    const r = res(); await tender({ method: 'POST', body: { name: 'bid.pdf', mime: 'application/pdf', data: 'JVBERi0=' } }, r);
    expect(r.code).toBe(200);
    const t = r.body.tender;
    expect(t.criteria.map(c => c.kind)).toEqual(['turnover', 'other']);
    expect(t.criteria[1].short).toBe('Company must be 10 years old');
    expect(t.items).toEqual([{ name: 'Laptop', quantity: '20', spec: '' }]);
    expect(t.documents).toEqual(['PAN', 'GST']); expect(t.closing).toBe(''); expect(t.fileName).toBe('bid.pdf'); expect(t.by).toBe('Mina');
    expect(calls[0][3]).toEqual({ mime: 'application/pdf', data: 'JVBERi0=', name: 'bid.pdf' });
  });
  it('rejects other file types, empty and oversize files, and people who cannot touch projects', async () => {
    let r = res(); await tender({ method: 'POST', body: { mime: 'application/zip', data: 'AA' } }, r); expect(r.code).toBe(400);
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: '' } }, r); expect(r.code).toBe(400);
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: 'A'.repeat(19 * 1024 * 1024) } }, r); expect(r.code).toBe(413);
    USER = { ...USER, perms: { projects: { edit: 'none', create: false } } };
    r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: 'AA' } }, r); expect(r.code).toBe(403);
  });
  it('says so when nothing was found', async () => {
    LLM = { criteria: [], items: [], documents: [] };
    const r = res(); await tender({ method: 'POST', body: { mime: 'image/png', data: 'AA' } }, r); expect(r.code).toBe(422);
  });
  it('the server keeps a cleaned tender on a project, and drops junk', () => {
    const doc = { projects: [], tasks: [], meetings: [], people: [], approvals: [], pipelines: {} };
    const user = { email: 'm@x.com', name: 'Mina', role: 'manager', perms: { projects: { view: 'all', edit: 'all', create: true, delete: false }, tasks: { view: 'all', edit: 'all', create: true, delete: false }, financials: true, meetings: 'edit', people: 'edit', comment: true } };
    const big = { ...cleanTender({ title: 'T', criteria: [{ kind: 'turnover', short: 'x'.repeat(500), text: 'y' }] }), evil: 'x' };
    const r = applyPatch(doc, { upsert: { projects: [{ id: 'p1', name: 'A', pipeline: 'gem', tender: big }, { id: 'p2', name: 'B', pipeline: 'gem', tender: 'garbage' }] } }, user, '2026-12-28T00:00:00.000Z');
    expect(r.doc.projects[0].tender.criteria[0].short.length).toBe(48); expect(r.doc.projects[0].tender.evil).toBeUndefined();
    expect('tender' in r.doc.projects[1]).toBe(false);
  });
});

describe('documents for an "other" chain', () => {
  it('cleans what the AI returns', () => {
    const r = cleanRequirements({ authority: 'MeitY', documents: [{ name: 'PAN' }, 'GST', { name: 'pan' }, { name: '' }], steps: ['File online', '', { text: 'Pay fee' }] });
    expect(r.documents.map(d => d.name)).toEqual(['PAN', 'GST']); expect(r.steps).toEqual(['File online', 'Pay fee']);
  });
  it('asks the model about what was written; only managers; needs text', async () => {
    LLM = { authority: 'BIS', summary: 'x', documents: [{ name: 'Test report' }], steps: [] };
    let r = res(); await docs({ method: 'POST', body: { what: 'BIS certificate' } }, r);
    expect(r.code).toBe(200); expect(r.body.documents[0].name).toBe('Test report'); expect(calls[0][1]).toContain('BIS certificate');
    r = res(); await docs({ method: 'POST', body: { what: '  ' } }, r); expect(r.code).toBe(400);
    USER = { ...USER, perms: { ...USER.perms, people: 'view' } };
    r = res(); await docs({ method: 'POST', body: { what: 'BIS' } }, r); expect(r.code).toBe(403);
  });
});

import { cleanTender as ct } from '../shared/tender.js';
describe('tender estimated value', () => {
  it('is kept as a whole rupee number, junk becomes 0', () => {
    expect(ct({ title: 'x', estimatedValue: 2500000.4 }).estimatedValue).toBe(2500000);
    expect(ct({ title: 'x', estimatedValue: '₹ 25,00,000' }).estimatedValue).toBe(2500000);
    expect(ct({ title: 'x', estimatedValue: 'n/a' }).estimatedValue).toBe(0);
    expect(ct({ title: 'x' }).estimatedValue).toBe(0);
  });
});

const { extractGemLinks, allowedUrl, fetchAttachment } = await import('./tenderLinks.js');
const { net } = await import('./routes/tender.js');
const SAMPLE = Buffer.from('%PDF-1.4\n<< /Type /Annot /A << /S /URI /URI (https://bidplus.gem.gov.in/resources/upload_nas/DecQ426/bidding/biddoc/bid-1/1797844798.pdf) >> >>\n<< /URI (https://bidplus.gem.gov.in/bidding/bid/downloadBuyerDoc/1/2.pdf) >> << /URI (https://bidplus.gem.gov.in/resources/x/1797844798.pdf) >>\n<< /URI (https://admin.gem.gov.in/apis/v1/gtc/pdfByDate/?date=20261221) >> << /URI (https://bidplus.gem.gov.in/bidding/bid/bidsla/99) >> << /URI (https://evil.example.com/a.pdf) >> << /URI (http://bidplus.gem.gov.in/a.pdf) >> << /URI (https://gem.gov.in.evil.com/a.pdf) >>', 'latin1');
describe('tender links', () => {
  it('finds only the gem.gov.in documents, once each, and skips generic pages', () => {
    expect(extractGemLinks(SAMPLE)).toEqual([
      'https://bidplus.gem.gov.in/resources/upload_nas/DecQ426/bidding/biddoc/bid-1/1797844798.pdf',
      'https://bidplus.gem.gov.in/bidding/bid/downloadBuyerDoc/1/2.pdf',
      'https://bidplus.gem.gov.in/resources/x/1797844798.pdf',
      'https://bidplus.gem.gov.in/bidding/bid/bidsla/99']);
  });
  it('keeps the text of the bid terms page (bidsla) and nothing else of the site', async () => {
    const html = '<html><script>var x=1;</script><nav>Login Sign Up</nav>PREAMBLE: Payment Calculation would be as below : Formula (inclusive of all taxes)= Price as per Buyer&rsquo;s Requirement (Lumpsum). ' + 'Service levels apply. '.repeat(30) + '<footer>WEB INFO Terms of Use</footer></html>';
    const f = async () => ({ ok: true, status: 200, headers: { get: k => (k === 'content-type' ? 'text/html; charset=UTF-8' : null) }, arrayBuffer: async () => Buffer.from(html) });
    const r = await fetchAttachment('https://bidplus.gem.gov.in/bidding/bid/bidsla/99', f);
    expect(r.ok).toBe(true); expect(r.text).toContain('Lumpsum'); expect(r.text).toContain('Buyer\'s Requirement'); expect(r.text).not.toContain('Login'); expect(r.text).not.toContain('Terms of Use'); expect(r.text).not.toContain('var x');
    const other = await fetchAttachment('https://bidplus.gem.gov.in/resources/x/1.pdf', f);
    expect(other.ok).toBe(false);
  });
  it('only https gem.gov.in addresses may be fetched', () => {
    expect(allowedUrl('https://bidplus.gem.gov.in/a.pdf')).toBeTruthy();
    for (const u of ['http://bidplus.gem.gov.in/a.pdf', 'https://gem.gov.in.evil.com/a', 'https://evil.com/gem.gov.in', 'https://user:p@bidplus.gem.gov.in/a', 'https://127.0.0.1/a', 'https://bidplus.gem.gov.in:8443/a', 'nonsense']) expect(allowedUrl(u)).toBeNull();
  });
  it('follows redirects only inside gem.gov.in, and only accepts a PDF', async () => {
    const pdf = Buffer.from('%PDF-1.4 hello');
    const mk = map => async u => { const v = map[u]; if (!v) throw new Error('unexpected ' + u); return v; };
    const ok = { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => pdf };
    let r = await fetchAttachment('https://bidplus.gem.gov.in/a.pdf', mk({ 'https://bidplus.gem.gov.in/a.pdf': { ok: false, status: 302, headers: { get: h => (h === 'location' ? 'https://fulfilment.gem.gov.in/b.pdf' : null) } }, 'https://fulfilment.gem.gov.in/b.pdf': ok }));
    expect(r.ok).toBe(true); expect(Buffer.from(r.data, 'base64').toString()).toBe('%PDF-1.4 hello');
    r = await fetchAttachment('https://bidplus.gem.gov.in/a.pdf', mk({ 'https://bidplus.gem.gov.in/a.pdf': { ok: false, status: 302, headers: { get: h => (h === 'location' ? 'https://evil.com/x.pdf' : null) } } }));
    expect(r.ok).toBe(false);
    r = await fetchAttachment('https://bidplus.gem.gov.in/a.pdf', mk({ 'https://bidplus.gem.gov.in/a.pdf': { ...ok, arrayBuffer: async () => Buffer.from('<html>login</html>') } }));
    expect(r.ok).toBe(false); expect(r.error).toMatch(/not a PDF/);
  });
  it('a tender PDF with links also reads Scope of Work, and says which link failed', async () => {
    const pdf = Buffer.from('%PDF-1.4\n<< /URI (https://bidplus.gem.gov.in/a/scope.pdf) >> << /URI (https://bidplus.gem.gov.in/a/bad.pdf) >>');
    const real = net.fetch;
    net.fetch = async u => (/bad/.test(u) ? { ok: false, status: 404, headers: { get: () => null } } : { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => Buffer.from('%PDF-1.4 scope') });
    LLM = (system, text, tool, file) => (tool.name === 'record_attachment'
      ? { kind: 'scope', title: 'Scope of Work', summary: 'Set up 5 labs.', deliverables: ['5 smart labs', ''], penalties: ['0.5% per week'], schedule: [{ label: 'Install', when: '30 days' }], conditions: ['Buyer gives site'] }
      : { criteria: [{ kind: 'turnover', short: 'T', text: 'x' }], items: [], documents: [], info: [{ label: 'Pre-bid', value: '28-12-2026' }, { label: '', value: 'x' }] });
    try {
      const r = res();
      await tender({ method: 'POST', body: { name: 'bid.pdf', mime: 'application/pdf', data: pdf.toString('base64') } }, r);
      expect(r.code).toBe(200);
      const t = r.body.tender;
      expect(t.info).toEqual([{ label: 'Pre-bid', value: '28-12-2026' }]);
      expect(t.scope).toHaveLength(2);
      expect(t.scope[0]).toMatchObject({ ok: true, kind: 'scope', title: 'Scope of Work', deliverables: ['5 smart labs'], penalties: ['0.5% per week'], schedule: [{ label: 'Install', when: '30 days' }], conditions: ['Buyer gives site'] });
      expect(t.scope[1]).toMatchObject({ ok: false });
      expect(t.scope[1].error).toMatch(/404/);
      expect(calls).toHaveLength(4);     // the bid, the one readable document (twice: summary, then who may bid), and the brief
    } finally { net.fetch = real; LLM = null; }
  });
  it('a photo has no links, so no scope is fetched', async () => {
    LLM = { criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [] };
    const r = res(); await tender({ method: 'POST', body: { mime: 'image/png', data: 'AA' } }, r);
    expect(r.body.tender.scope).toEqual([]); expect(calls).toHaveLength(2);
  });
});

describe('tender links: same file under several names', () => {
  it('reads each distinct file once', async () => {
    const pdf = Buffer.from('%PDF-1.4\n<< /URI (https://bidplus.gem.gov.in/a/1.pdf) >> << /URI (https://bidplus.gem.gov.in/a/2.pdf) >> << /URI (https://bidplus.gem.gov.in/a/3.pdf) >>');
    const real = net.fetch;
    net.fetch = async u => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => Buffer.from(/3/.test(u) ? '%PDF-1.4 other' : '%PDF-1.4 same') });
    LLM = (s, t, tool) => (tool.name === 'record_attachment' ? { kind: 'scope', title: 'Doc', summary: 's', deliverables: ['d'] } : { criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [] });
    calls.length = 0;
    try {
      const r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: pdf.toString('base64') } }, r);
      expect(r.body.tender.scope).toHaveLength(2); expect(calls).toHaveLength(6);
    } finally { net.fetch = real; LLM = null; }
  });
});

describe('tender background job', () => {
  it('answers at once with a job, shows progress, then the tender; only its owner can see it', async () => {
    let release; const gate = new Promise(r => { release = r; });
    LLM = async () => { await gate; return { criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [] }; };
    const a = res(); await tenderRaw({ method: 'POST', body: { name: 'x.pdf', mime: 'application/pdf', data: 'JVBERi0=' } }, a);
    expect(a.code).toBe(202); expect(a.body.job).toMatchObject({ name: 'x.pdf', status: 'running' }); expect(a.body.job.tender).toBeUndefined();
    const id = a.body.job.id;
    let g = res(); await tenderRaw({ method: 'GET', query: { job: id } }, g); expect(g.body.job.status).toBe('running'); expect(g.body.job.step).toMatch(/Reading/);
    let l = res(); await tenderRaw({ method: 'GET', query: {} }, l); expect(l.body.jobs.map(j => j.id)).toEqual([id]);
    release(); await jobPromise(id);
    g = res(); await tenderRaw({ method: 'GET', query: { job: id } }, g); expect(g.body.job).toMatchObject({ status: 'done', progress: 100 }); expect(g.body.job.tender.criteria).toHaveLength(1);
    const real = USER; USER = { ...USER, email: 'other@x.com' };
    g = res(); await tenderRaw({ method: 'GET', query: { job: id } }, g); expect(g.code).toBe(404);
    l = res(); await tenderRaw({ method: 'GET', query: {} }, l); expect(l.body.jobs).toEqual([]);
    USER = real;
  });
  it('a failed read ends as an error job, and no more than three run at once', async () => {
    LLM = async () => { throw new Error('boom'); };
    const r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: 'JVBERi0=' } }, r); expect(r.code).toBe(502); expect(r.body.error).toMatch(/boom/);
    let release; const gate = new Promise(x => { release = x; }); LLM = async () => { await gate; return { criteria: [], items: [], documents: [] }; };
    const ids = [];
    for (let i = 0; i < 3; i++) { const a = res(); await tenderRaw({ method: 'POST', body: { mime: 'application/pdf', data: 'JVBERi0=' } }, a); expect(a.code).toBe(202); ids.push(a.body.job.id); }
    const x = res(); await tenderRaw({ method: 'POST', body: { mime: 'application/pdf', data: 'JVBERi0=' } }, x); expect(x.code).toBe(429);
    release(); await Promise.all(ids.map(jobPromise));
  });
});

describe('values that only the linked documents have', () => {
  it('takes the estimated cost, closing date and contacts from the Scope of Work when the bid page lacks them', async () => {
    const pdf = Buffer.from('%PDF-1.4\n<< /URI (https://bidplus.gem.gov.in/a/scope.pdf) >>');
    const real = net.fetch;
    net.fetch = async () => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => Buffer.from('%PDF-1.4 scope') });
    LLM = (s, t, tool) => (tool.name === 'record_attachment'
      ? { kind: 'scope', title: 'Smart Class Lab', summary: 'Install labs.', deliverables: ['d'], estimatedValue: 11370000, closing: '2027-01-11', contacts: [{ label: 'Number of sites', value: '30 hostels' }] }
      : { criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [], estimatedValue: 0, closing: '', info: [{ label: 'Pre-bid', value: 'x' }] });
    try {
      const r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: pdf.toString('base64') } }, r);
      const t = r.body.tender;
      expect(t.estimatedValue).toBe(11370000); expect(t.closing).toBe('2027-01-11');
      expect(t.info).toEqual([{ label: 'Pre-bid', value: 'x' }, { label: 'Number of sites', value: '30 hostels' }]);
      expect(t.title).toBe('Smart Class Lab');
    } finally { net.fetch = real; LLM = null; }
  });
});

describe('the one-page brief', () => {
  it('is put together from the bid page and every linked document, and cleaned', async () => {
    const pdf = Buffer.from('%PDF-1.4\n<< /URI (https://bidplus.gem.gov.in/a/tender.pdf) >>');
    const real = net.fetch;
    net.fetch = async () => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => Buffer.from('%PDF-1.4 doc') });
    let briefInput = '';
    LLM = (system, text, tool) => {
      if (tool.name === 'record_brief') { briefInput = text; return { overview: 'Panels for 30 hostels.', keyFacts: [{ label: 'Last date', value: '11-01-2027 3:00 PM' }, { label: '', value: 'x' }],
        eligibility: { vendor: [{ criterion: 'Turnover', requirement: '₹56.85 lakh avg' }], oem: [{ criterion: 'Turnover', requirement: '₹4.55 crore avg' }, { criterion: '', requirement: 'junk' }], either: [{ criterion: '15 years registered', requirement: 'OEM/Bidder' }] },
        marks: [{ parameter: 'Experience', marks: '45', note: 'unclear' }], conflicts: [{ topic: 'Security deposit', detail: 'GeM: ePBG No; document: 3%' }], missing: ['Quantity of panels', ''], nextSteps: ['Ask buyer in writing'] }; }
      if (tool.name === 'record_eligibility') return { vendor: [{ criterion: 'turnover', requirement: 'dup' }, { criterion: 'Affidavit', requirement: '₹100 notarised' }], oem: [{ criterion: 'ISO 9001', requirement: 'certificate' }], either: [{ criterion: '15 years registered', requirement: 'OEM/Bidder' }], marks: [{ parameter: 'Experience', marks: '45' }] };
      if (tool.name === 'record_attachment') return { kind: 'scope', title: 'Tender document', summary: 's', deliverables: ['d'], terms: [{ label: 'Security deposit', value: '3%' }], eligibility: { vendor: [{ criterion: 'Turnover', requirement: '₹56.85 lakh' }] } };
      return { title: 'Smart class', criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [] };
    };
    try {
      const r = res(); await tender({ method: 'POST', body: { mime: 'application/pdf', data: pdf.toString('base64') } }, r);
      const b = r.body.tender.brief;
      expect(b.overview).toBe('Panels for 30 hostels.');
      expect(b.keyFacts).toEqual([{ label: 'Last date', value: '11-01-2027 3:00 PM' }]);
      expect(b.eligibility.vendor).toHaveLength(1); expect(b.eligibility.oem).toEqual([{ criterion: 'Turnover', requirement: '₹4.55 crore avg' }]); expect(b.eligibility.either[0].criterion).toBe('15 years registered');
      expect(b.marks[0]).toEqual({ parameter: 'Experience', marks: '45', note: 'unclear' });
      expect(b.conflicts).toEqual([{ topic: 'Security deposit', detail: 'GeM: ePBG No; document: 3%' }]);
      expect(b.missing).toEqual(['Quantity of panels']); expect(b.nextSteps).toEqual(['Ask buyer in writing']);
      expect(briefInput).toContain('Security deposit'); expect(briefInput).toContain('linkedDocuments');
      // the narrower pass adds what the summary pass skipped, without repeating a condition
      expect(briefInput).toContain('15 years registered'); expect(briefInput).toContain('ISO 9001'); expect(briefInput).toContain('Affidavit');
      expect((briefInput.match(/"criterion":"Turnover"/gi) || [])).toHaveLength(1);
    } finally { net.fetch = real; LLM = null; }
  });
  it('a failed brief does not lose the rest of the tender', async () => {
    LLM = (s, t, tool) => { if (tool.name === 'record_brief') throw new Error('overloaded'); return { criteria: [{ kind: 'other', short: 'a', text: 'a' }], items: [], documents: [] }; };
    const r = res(); await tender({ method: 'POST', body: { mime: 'image/png', data: 'AA' } }, r);
    expect(r.code).toBe(200); expect(r.body.tender.brief).toBeNull(); expect(r.body.tender.criteria).toHaveLength(1);
  });
});
