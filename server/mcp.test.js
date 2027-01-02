import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';

const mem = new Map();
vi.mock('./store.js', () => ({
  readRow: async (id, fb) => (mem.has(id) ? JSON.parse(JSON.stringify(mem.get(id))) : fb),
  writeRow: async (id, d) => { mem.set(id, JSON.parse(JSON.stringify(d))); },
  withLock: (id, fn) => fn(),
  usingSupabase: () => false,
}));
let FROM_LINKS = null;
vi.mock('./routes/tender.js', () => ({ tenderFromUrls: async urls => FROM_LINKS(urls) }));
const oauth = await import('./mcp/oauth.js');
const { default: mcp } = await import('./routes/mcp.js');
const { invalidateAccess } = await import('./gate.js');

const ME = 'shubhamgoyal5595@gmail.com';
const res = () => { const r = { code: 200, body: null, headers: {}, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; }, end(b) { if (b !== undefined) r.body = b; return r; }, setHeader(k, v) { r.headers[k] = v; } }; return r; };
const req = (o = {}) => ({ headers: { host: 'app.test' }, query: {}, body: {}, ...o });
const b64 = b => Buffer.from(b).toString('base64url');
const verifier = 'v'.repeat(50);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

beforeEach(async () => {
  mem.clear(); invalidateAccess(); await oauth.saveAllowedEmails([ME]);
  process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.PUBLIC_URL = 'https://app.test';
  mem.set('access', { users: [{ email: ME, name: 'Shubham Goyal', role: 'ceo', active: true }, { email: 'intern@x.com', name: 'Intern', role: 'intern', active: true }], roles: {} });
  mem.set('main', { projects: [], tasks: [], meetings: [], people: [], approvals: [], pipelines: { gem: { label: 'GeM Tenders', icon: 'x', stages: [{ id: 's1', label: 'S', full: 'S' }] } } });
});
afterEach(() => { vi.unstubAllGlobals(); });

async function connect(email = ME) {
  let r = res(); oauth.register(req({ body: { redirect_uris: [REDIRECT], client_name: 'Claude' } }), r);
  const client_id = r.body.client_id;
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ aud: 'cid', email, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 600) }) }));
  r = res(); await oauth.confirm(req({ body: { client_id, redirect_uri: REDIRECT, state: 's1', code_challenge: challenge, credential: 'google-id-token' } }), r);
  if (r.code !== 200) return { fail: r };
  const code = new URL(r.body.redirect).searchParams.get('code');
  const t = res(); await oauth.token(req({ body: { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id } }), t);
  return { client_id, code, t, redirect: r.body.redirect };
}
const call = async (token, msg) => { const r = res(); await mcp(req({ method: 'POST', headers: { host: 'app.test', authorization: 'Bearer ' + token }, body: msg }), r); return r; };

describe('who may connect', () => {
  it('is switched off without a Google login gate', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const r = res(); await mcp(req({ method: 'POST', body: {} }), r); expect(r.code).toBe(404);
  });
  it('nobody can connect until an admin allows an account, and removing it cuts the token off', async () => {
    await oauth.saveAllowedEmails([]);
    expect((await connect()).fail.code).toBe(403);
    await oauth.saveAllowedEmails([ME]);
    const { t } = await connect();
    expect((await call(t.body.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).code).toBe(200);
    await oauth.saveAllowedEmails([]);
    expect((await call(t.body.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).code).toBe(401);
  });
  it('the admin route lists and saves the accounts (users right needed)', async () => {
    const { default: route } = await import('./routes/claudeAccess.js');
    const { signSession } = await import('./session.js');
    const as = (email, method, body) => req({ method, body, headers: { host: 'app.test', authorization: 'Bearer ' + signSession(email) } });
    const a = mem.get('access'); a.roles = { ...(a.roles || {}) }; mem.set('access', a); invalidateAccess();
    let r = res(); await route(as('intern@x.com', 'POST', { emails: [ME] }), r); expect(r.code).toBe(403);
    r = res(); await route(as(ME, 'POST', { emails: [ME, 'bad'] }), r); expect(r.code).toBe(400);
    r = res(); await route(as(ME, 'POST', { emails: [' Other@X.com ', ME] }), r); expect(r.body.emails).toEqual(['other@x.com', ME]);
    r = res(); await route(as(ME, 'GET'), r); expect(r.body).toMatchObject({ emails: ['other@x.com', ME], url: 'https://app.test/mcp' });
  });
});

describe('sign-in (OAuth)', () => {
  it('publishes its discovery documents', () => {
    let r = res(); oauth.resourceMetadata(req(), r); expect(r.body).toMatchObject({ resource: 'https://app.test/mcp', authorization_servers: ['https://app.test'] });
    r = res(); oauth.serverMetadata(req(), r); expect(r.body).toMatchObject({ authorization_endpoint: 'https://app.test/oauth/authorize', token_endpoint: 'https://app.test/oauth/token', code_challenge_methods_supported: ['S256'] });
  });
  it('only registers claude.ai / claude.com / localhost redirect addresses', () => {
    let r = res(); oauth.register(req({ body: { redirect_uris: ['https://evil.example.com/cb'] } }), r); expect(r.code).toBe(400);
    r = res(); oauth.register(req({ body: { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] } }), r); expect(r.code).toBe(201); expect(r.body.client_id).toMatch(/^olm\./);
    r = res(); oauth.register(req({ body: { redirect_uris: ['http://localhost:6274/cb'] } }), r); expect(r.code).toBe(201);
  });
  it('shows the Google page only for a registered client with PKCE', async () => {
    let r = res(); oauth.register(req({ body: { redirect_uris: [REDIRECT] } }), r); const cid = r.body.client_id;
    r = res(); await oauth.authorizePage(req({ query: { client_id: cid, redirect_uri: REDIRECT, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'x' } }), r);
    expect(r.code).toBe(200); expect(r.body).toContain(ME); expect(r.body).toContain('accounts.google.com/gsi/client');
    r = res(); await oauth.authorizePage(req({ query: { client_id: cid, redirect_uri: 'https://claude.ai/other', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' } }), r); expect(r.code).toBe(400);
    r = res(); await oauth.authorizePage(req({ query: { client_id: cid, redirect_uri: REDIRECT, response_type: 'code' } }), r); expect(r.code).toBe(400);
  });
  it('gives the allowed Google account a code, then tokens (PKCE checked), and refreshes', async () => {
    const c = await connect();
    expect(c.redirect).toContain(REDIRECT); expect(new URL(c.redirect).searchParams.get('state')).toBe('s1');
    expect(c.t.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 }); expect(c.t.body.access_token).toMatch(/^olm\./);
    const bad = res(); await oauth.token(req({ body: { grant_type: 'authorization_code', code: c.code, code_verifier: 'wrong'.repeat(10), redirect_uri: REDIRECT, client_id: c.client_id } }), bad); expect(bad.code).toBe(400);
    const other = res(); await oauth.token(req({ body: { grant_type: 'authorization_code', code: c.code, code_verifier: verifier, redirect_uri: 'https://claude.ai/x', client_id: c.client_id } }), other); expect(other.code).toBe(400);
    const rf = res(); await oauth.token(req({ body: { grant_type: 'refresh_token', refresh_token: c.t.body.refresh_token } }), rf); expect(rf.code).toBe(200); expect(rf.body.access_token).toMatch(/^olm\./);
  });
  it('refuses any other Google account, and a Google token for another app', async () => {
    const c = await connect('intern@x.com'); expect(c.fail.code).toBe(403);
    let r = res(); oauth.register(req({ body: { redirect_uris: [REDIRECT] } }), r);
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ aud: 'someone-elses-app', email: ME, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 600) }) }));
    r = res(); await oauth.confirm(req({ body: { client_id: r.body && r.body.client_id, redirect_uri: REDIRECT, code_challenge: challenge, credential: 'x' } }), r); expect(r.code).toBeGreaterThanOrEqual(400);
  });
});

describe('the /mcp endpoint', () => {
  it('asks for a sign-in when there is no valid token', async () => {
    const r = await call('nonsense', { jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(r.code).toBe(401); expect(r.headers['WWW-Authenticate']).toContain('resource_metadata="https://app.test/.well-known/oauth-protected-resource"');
  });
  it('does the MCP handshake and lists the tools', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } });
    expect(r.body.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'ledgeop' } }); expect(r.body.result.capabilities.tools).toBeDefined();
    r = await call(tok, { jsonrpc: '2.0', method: 'notifications/initialized' }); expect(r.code).toBe(202);
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/list' }); expect(r.body.result.tools.map(x => x.name)).toEqual(expect.arrayContaining(['add_tender_project', 'add_tender_from_links', 'list_projects', 'add_task', 'list_pipelines', 'add_project', 'create_pipeline', 'update_task', 'update_project', 'list_meetings', 'add_meeting', 'add_person', 'list_followups']));
    r = await call(tok, { jsonrpc: '2.0', id: 3, method: 'nope' }); expect(r.body.error.code).toBe(-32601);
  });
  const inbox = () => (mem.get('tender_inbox') || { items: [] }).items;
  const review = async (method, body, email = ME) => { const { default: route } = await import('./routes/tenderInbox.js'); const { signSession } = await import('./session.js'); const r = res(); await route(req({ method, body, headers: { host: 'app.test', authorization: 'Bearer ' + signSession(email) } }), r); return r; };
  it('sends a tender to the review sheet — nothing becomes a project until it is kept', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    const args = { name: 'Smart Class Korba', bidNo: 'GEM/2026/B/8405830', department: 'Tribal Welfare Korba', closing: '2099-01-11', estimatedValue: 11370000, overview: 'Panels for 30 hostels.',
      category: 'non_ai', country: 'India', state: 'Chhattisgarh', sector: 'Tribal welfare', pdfUrl: 'https://bidplus.gem.gov.in/a.pdf', mustHave: ['ISO 9001', 'MAF'], benchmarks: [{ label: 'Turnover', value: '₹56.85 L' }], otherTerms: ['Payment in 45 days'],
      keyFacts: [{ label: 'EMD', value: '₹1,13,700' }], eligibility: { vendor: [{ criterion: 'Turnover', requirement: '₹56.85 lakh' }], oem: [{ criterion: 'Turnover', requirement: '₹4.55 crore' }], either: [{ criterion: '15 years registered', requirement: 'OEM/Bidder' }] },
      criteria: [{ kind: 'turnover', short: 'Turnover ₹56.85 L+', text: 'x' }], conflicts: [{ topic: 'Security deposit', detail: 'No vs 3%' }], deliverables: ['75-inch panels'] };
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_project', arguments: args } });
    expect(r.body.result.isError).toBeUndefined(); expect(r.body.result.content[0].text).toContain('review sheet');
    expect(mem.get('main').projects).toHaveLength(0); expect(mem.get('main').tasks).toHaveLength(0);
    expect(inbox()).toHaveLength(1);
    expect(inbox()[0]).toMatchObject({ status: 'pending', name: 'Smart Class Korba', by: ME });
    expect(inbox()[0].tender).toMatchObject({ bidNo: 'GEM/2026/B/8405830', category: 'non_ai', state: 'Chhattisgarh', country: 'India', sector: 'Tribal welfare', pdfUrl: 'https://bidplus.gem.gov.in/a.pdf' });
    expect(inbox()[0].tender.brief).toMatchObject({ mustHave: ['ISO 9001', 'MAF'], otherTerms: ['Payment in 45 days'] }); expect(inbox()[0].tender.brief.benchmarks[0].label).toBe('Turnover');
    // the same bid sent again replaces the waiting row instead of doubling it
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_tender_project', arguments: { ...args, overview: 'Updated overview.' } } });
    expect(r.body.result.content[0].text).toContain('Updated the waiting entry'); expect(inbox()).toHaveLength(1); expect(inbox()[0].tender.brief.overview).toBe('Updated overview.');
    // keep → the project and its submit-the-bid task appear
    let l = await review('GET'); expect(l.body.items[0]).toMatchObject({ status: 'pending', exists: false });
    r = await review('POST', { action: 'keep', id: inbox()[0].id }); expect(r.code).toBe(200);
    const doc = mem.get('main'); const p = doc.projects[0];
    expect(p).toMatchObject({ pipeline: 'gem', name: 'Smart Class Korba', client: 'Tribal Welfare Korba', value: 11370000, assignee: 'Shubham Goyal' });
    expect(doc.tasks).toHaveLength(1); expect(doc.tasks[0]).toMatchObject({ projectId: p.id, due: '2099-01-09', pipeline: 'gem' });
    expect(inbox()[0]).toMatchObject({ status: 'kept', projectId: p.id, created: true });
    // undo the keep → back to waiting, the project and the task are gone again
    r = await review('POST', { action: 'undo', id: inbox()[0].id }); expect(r.code).toBe(200);
    expect(mem.get('main').projects).toHaveLength(0); expect(mem.get('main').tasks).toHaveLength(0); expect(inbox()[0].status).toBe('pending');
  });
  it('discard and undo, keep all, and a second keep of the same bid only updates the project', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    const send = (n, bid) => call(tok, { jsonrpc: '2.0', id: n, method: 'tools/call', params: { name: 'add_tender_project', arguments: { name: 'T' + n, bidNo: bid, closing: '2099-03-10', overview: 'x' } } });
    await send(1, 'GEM/2099/B/1'); await send(2, 'GEM/2099/B/2'); expect(inbox()).toHaveLength(2);
    let r = await review('POST', { action: 'discard', id: inbox()[0].id }); expect(r.code).toBe(200); expect(inbox()[0].status).toBe('discarded');
    r = await review('POST', { action: 'undo', id: inbox()[0].id }); expect(inbox()[0].status).toBe('pending');
    r = await review('POST', { action: 'discard', id: inbox()[0].id });
    r = await review('POST', { action: 'keepAll' }); expect(r.body.kept).toBe(1); expect(mem.get('main').projects).toHaveLength(1);
    expect(inbox().map(i => i.status)).toEqual(['discarded', 'kept']);
    await send(3, 'GEM/2099/B/2'); expect(inbox().filter(i => i.status === 'pending')).toHaveLength(1);
    const l = await review('GET'); expect(l.body.items.find(i => i.status === 'pending').exists).toBe(true);
    r = await review('POST', { action: 'keep', id: inbox().find(i => i.status === 'pending').id }); expect(mem.get('main').projects).toHaveLength(1);
    r = await review('POST', { action: 'undo', id: inbox().find(i => i.created === false && i.status === 'kept').id }); expect(r.code).toBe(409);
  });
  it('the review sheet is for people who can create projects only', async () => {
    const r = await review('GET', undefined, 'intern@x.com'); expect(r.code).toBe(403);
  });
  it('reads a tender from PDF addresses on the server and puts it on the review sheet', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    let seen = null;
    FROM_LINKS = async urls => { seen = urls; return { ok: true, pdf: Buffer.from('%PDF-1.4 demo').toString('base64'), tender: { title: 'Smart Class Korba', bidNo: 'GEM/2026/B/9', department: 'Tribal Welfare', closing: '2099-03-10', estimatedValue: 5000000, summary: 'x', brief: { overview: 'Panels.', eligibility: { vendor: [{ criterion: 'GST', requirement: 'x' }], oem: [], either: [] }, conflicts: [{ topic: 'Payment', detail: 'd' }] }, scope: [{ kind: 'scope', ok: true, title: 'Scope' }] } }; };
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_from_links', arguments: { urls: ['https://bidplus.gem.gov.in/a.pdf'], bidNo: 'GEM/2026/B/8405830', closing: '2099-04-20' } } });
    expect(r.body.result.isError).toBeUndefined(); expect(seen).toEqual(['https://bidplus.gem.gov.in/a.pdf']);
    expect(r.body.result.content[0].text).toContain('review sheet'); expect(r.body.result.content[0].text).toContain('vendor 1');
    expect(mem.get('main').projects).toHaveLength(0);
    expect(inbox()[0].hasPdf).toBe(true);
    const pdf = await review('GET', undefined); expect(pdf.body.items[0].hasPdf).toBe(true);
    const { default: route } = await import('./routes/tenderInbox.js'); const { signSession } = await import('./session.js'); const pr = res();
    await route(req({ method: 'GET', query: { pdf: inbox()[0].id }, headers: { host: 'app.test', authorization: 'Bearer ' + signSession(ME) } }), pr);
    expect(pr.code).toBe(200); expect(pr.headers['Content-Type']).toBe('application/pdf'); expect(String(pr.body)).toContain('%PDF-1.4 demo');
    const miss = res(); await route(req({ method: 'GET', query: { pdf: 'nope' }, headers: { host: 'app.test', authorization: 'Bearer ' + signSession(ME) } }), miss); expect(miss.code).toBe(404);
    expect(inbox()[0].tender).toMatchObject({ bidNo: 'GEM/2026/B/8405830', closing: '2099-04-20' });
    await review('POST', { action: 'keep', id: inbox()[0].id });
    expect(mem.get('main').projects[0]).toMatchObject({ name: 'Smart Class Korba', pipeline: 'gem', value: 5000000 }); expect(mem.get('main').tasks[0].due).toBe('2099-04-18');
    FROM_LINKS = async () => ({ ok: false, error: 'Only https addresses on gem.gov.in can be read (not https://evil.com/a.pdf).' });
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_tender_from_links', arguments: { urls: ['https://evil.com/a.pdf'] } } });
    expect(r.body.result.isError).toBe(true); expect(r.body.result.content[0].text).toContain('gem.gov.in'); expect(inbox()).toHaveLength(1);
  });
  it('lists projects and adds a task kept 2 days before the bid closes', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_project', arguments: { name: 'Smart Class Korba', bidNo: 'GEM/2099/B/1', closing: '2099-06-10', overview: 'x' } } });
    await review('POST', { action: 'keepAll' });
    let r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: { query: 'korba' } } });
    expect(r.body.result.content[0].text).toContain('GEM/2099/B/1'); expect(r.body.result.content[0].text).toContain('"openTasks": 1');
    r = await call(tok, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'add_task', arguments: { title: 'Collect GST copies', project: 'korba', due: '2099-06-30' } } });
    expect(r.body.result.content[0].text).toContain('2099-06-08');
    expect(mem.get('main').tasks.find(x => x.title === 'Collect GST copies').due).toBe('2099-06-08');
    r = await call(tok, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'add_task', arguments: { title: 'x', project: 'no such project' } } });
    expect(r.body.result.isError).toBe(true);
  });
  it('a token for a user who was removed or deactivated stops working at once', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    const a = mem.get('access'); a.users[0].active = false; mem.set('access', a); invalidateAccess();
    const r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/list' }); expect(r.code).toBe(401);
  });
  it('Claude can add a project to an existing pipeline, create a pipeline, and the pipeline is a choice', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const ap = r.body.result.tools.find(x => x.name === 'add_project'); expect(ap.inputSchema.properties.pipeline.enum.length).toBeGreaterThan(0);
    expect(r.body.result.tools.map(x => x.name)).toEqual(expect.arrayContaining(['list_pipelines', 'add_project', 'create_pipeline']));
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_pipeline', arguments: { name: 'Consulting Work', stages: ['Lead', 'Quote', 'Won'] } } });
    expect(r.body.result.isError).toBeUndefined(); expect(r.body.result.content[0].text).toContain('consulting_work');
    expect(mem.get('main').pipelines.consulting_work.stages.map(s => s.label)).toEqual(['Lead', 'Quote', 'Won']);
    r = await call(tok, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_pipeline', arguments: { name: 'consulting work' } } });
    expect(r.body.result.isError).toBe(true);
    r = await call(tok, { jsonrpc: '2.0', id: 4, method: 'tools/list' });
    expect(r.body.result.tools.find(x => x.name === 'add_project').inputSchema.properties.pipeline.enum).toContain('Consulting Work');
    r = await call(tok, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'add_project', arguments: { name: 'Audit for Raipur Nagar Nigam', pipeline: 'Consulting Work', client: 'RMC', value: 250000, firstTask: 'Send quote', firstTaskDue: '2099-02-01' } } });
    expect(r.body.result.isError).toBeUndefined();
    const p = mem.get('main').projects.find(x => x.name === 'Audit for Raipur Nagar Nigam');
    expect(p).toMatchObject({ pipeline: 'consulting_work', client: 'RMC', value: 250000, status: 'pipeline' });
    expect(mem.get('main').tasks.find(x => x.title === 'Send quote')).toMatchObject({ projectId: p.id, due: '2099-02-01' });
    r = await call(tok, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'add_project', arguments: { name: 'X', pipeline: 'no such pipeline' } } });
    expect(r.body.result.isError).toBe(true); expect(r.body.result.content[0].text).toContain('create_pipeline');
    r = await call(tok, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_pipelines', arguments: {} } });
    expect(r.body.result.content[0].text).toContain('Consulting Work');
  });

  it('Claude can read and change tasks, projects, meetings and contacts — deletes need confirm', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    const run = async (name, args) => { const r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }); return { err: !!r.body.result.isError, text: r.body.result.content[0].text }; };
    expect((await run('add_project', { name: 'Alpha Co', pipeline: 'GeM Tenders', value: 1000 })).err).toBe(false);
    expect((await run('add_task', { title: 'Call Alpha', project: 'alpha', due: '2020-01-01' })).err).toBe(false);
    let r = await run('list_tasks', { overdue: true }); expect(r.text).toContain('Call Alpha');
    expect((await run('update_task', { task: 'call alpha', status: 'done' })).err).toBe(false);
    expect(mem.get('main').tasks.find(x => x.title === 'Call Alpha').status).toBe('done');
    expect((await run('list_tasks', {})).text).toBe('No tasks match.');
    expect((await run('update_project', { project: 'alpha', status: 'sanctioned', notes: 'Met them', value: 5000 })).err).toBe(false);
    const p = mem.get('main').projects.find(x => x.name === 'Alpha Co'); expect(p.status).toBe('sanctioned'); expect(p.value).toBe(5000); expect(p.notes).toContain('Met them');
    expect((await run('get_project', { project: 'alpha' })).text).toContain('Call Alpha');
    expect((await run('add_meeting', { title: 'Site visit', datetime: '2099-01-05T10:00', kind: 'visit', attendees: ['Mr Rao'] })).err).toBe(false);
    expect((await run('add_meeting', { title: 'Old call', datetime: '2020-01-05T10:00' })).err).toBe(false);
    expect((await run('list_meetings', {})).text.indexOf('Site visit')).toBeLessThan((await run('list_meetings', {})).text.indexOf('Old call'));
    expect((await run('add_person', { name: 'Mr Rao', phone: '+91 98765 43210', role: 'EE' })).err).toBe(false);
    expect((await run('list_people', { query: 'rao' })).text).toContain('919876543210'.slice(0, 0) + '+919876543210');
    expect((await run('delete_task', { task: 'call alpha' })).err).toBe(true);
    expect((await run('delete_task', { task: 'call alpha', confirm: true })).err).toBe(false);
    expect(mem.get('main').tasks.find(x => x.title === 'Call Alpha')).toBeUndefined();
    expect((await run('add_oem', { project: 'alpha', name: 'Dell India', product: 'Laptops', status: 'contacted', phone: '98765 43210', notes: 'Asked for MAF' })).err).toBe(false);
    expect((await run('add_oem', { project: 'alpha', name: 'Dell India', product: 'Laptops', status: 'quote', quote: 4500000 })).text).toContain('Updated');
    expect(mem.get('main').projects.find(x => x.name === 'Alpha Co').oems).toMatchObject([{ name: 'Dell India', status: 'quote', quote: 4500000 }]);
    expect((await run('update_oem', { project: 'alpha', oem: 'dell', status: 'authorised', notes: 'MAF received' })).err).toBe(false);
    expect((await run('get_project', { project: 'alpha' })).text).toContain('MAF received');
    expect((await run('update_oem', { project: 'alpha', oem: 'nobody' })).err).toBe(true);
    expect((await run('add_oem', { project: 'alpha', name: 'HP', product: 'Printers', qty: 10, rate: 20000, discount: 10 })).err).toBe(false);
    expect(mem.get('main').projects.find(x => x.name === 'Alpha Co').oems.find(o => o.name === 'HP')).toMatchObject({ qty: 10, rate: 20000, discount: 10, quote: 180000 });
    mem.get('main').projects.find(x => x.name === 'Alpha Co').oems = mem.get('main').projects.find(x => x.name === 'Alpha Co').oems.filter(o => o.name !== 'HP');
    const many = await run('add_oems', { project: 'alpha', oems: [{ name: 'Cisco', product: 'Switches', notes: 'Authorised partner in Raipur' }, { name: 'Dell India', product: 'Laptops', notes: 'again' }, { name: '' }] });
    expect(many.err).toBe(false); expect(many.text).toContain('1 new OEM');
    expect(mem.get('main').projects.find(x => x.name === 'Alpha Co').oems.map(o => o.name)).toEqual(['Dell India', 'Cisco']);
    mem.get('main').projects.find(x => x.name === 'Alpha Co').tender = { bidNo: 'GEM/1', items: [{ name: 'Switch', quantity: '10', spec: '24 port' }], brief: { eligibility: { oem: [{ criterion: 'MAF', requirement: 'OEM authorisation' }] } }, scope: [{ kind: 'atc', title: 'ATC', conditions: ['Onsite warranty 3 years'] }] };
    const gp = (await run('get_project', { project: 'alpha' })).text;
    expect(gp).toContain('24 port'); expect(gp).toContain('OEM authorisation'); expect(gp).toContain('Onsite warranty 3 years');
    expect((await run('summary', {})).text).toContain('openTasks');
  });

});
