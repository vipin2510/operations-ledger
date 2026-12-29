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
const res = () => { const r = { code: 200, body: null, headers: {}, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; }, end() { return r; }, setHeader(k, v) { r.headers[k] = v; } }; return r; };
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
  it('does the MCP handshake and lists three tools', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } });
    expect(r.body.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'ledgeop' } }); expect(r.body.result.capabilities.tools).toBeDefined();
    r = await call(tok, { jsonrpc: '2.0', method: 'notifications/initialized' }); expect(r.code).toBe(202);
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/list' }); expect(r.body.result.tools.map(x => x.name)).toEqual(['add_tender_project', 'add_tender_from_links', 'list_projects', 'add_task']);
    r = await call(tok, { jsonrpc: '2.0', id: 3, method: 'nope' }); expect(r.body.error.code).toBe(-32601);
  });
  it('adds a tender as a GeM project with its brief and a submit-the-bid task, once per bid number', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    const args = { name: 'Smart Class Korba', bidNo: 'GEM/2026/B/8405830', department: 'Tribal Welfare Korba', closing: '2099-01-11', estimatedValue: 11370000, overview: 'Panels for 30 hostels.',
      keyFacts: [{ label: 'EMD', value: '₹1,13,700' }], eligibility: { vendor: [{ criterion: 'Turnover', requirement: '₹56.85 lakh' }], oem: [{ criterion: 'Turnover', requirement: '₹4.55 crore' }], either: [{ criterion: '15 years registered', requirement: 'OEM/Bidder' }] },
      criteria: [{ kind: 'turnover', short: 'Turnover ₹56.85 L+', text: 'x' }], conflicts: [{ topic: 'Security deposit', detail: 'No vs 3%' }], deliverables: ['75-inch panels'] };
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_project', arguments: args } });
    expect(r.body.result.isError).toBeUndefined(); expect(r.body.result.content[0].text).toContain('Added the project');
    let doc = mem.get('main');
    expect(doc.projects).toHaveLength(1);
    const p = doc.projects[0];
    expect(p).toMatchObject({ pipeline: 'gem', name: 'Smart Class Korba', client: 'Tribal Welfare Korba', value: 11370000, assignee: 'Shubham Goyal' });
    expect(p.tender.bidNo).toBe('GEM/2026/B/8405830'); expect(p.tender.brief.eligibility.either[0].criterion).toBe('15 years registered'); expect(p.tender.criteria[0].short).toBe('Turnover ₹56.85 L+');
    expect(p.tender.scope[0].deliverables).toEqual(['75-inch panels']);
    expect(doc.tasks).toHaveLength(1); expect(doc.tasks[0]).toMatchObject({ projectId: p.id, due: '2099-01-09', pipeline: 'gem' }); expect(doc.tasks[0].title).toContain('Submit the bid');
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_tender_project', arguments: { ...args, overview: 'Updated overview.' } } });
    expect(r.body.result.content[0].text).toContain('already existed');
    doc = mem.get('main'); expect(doc.projects).toHaveLength(1); expect(doc.projects[0].tender.brief.overview).toBe('Updated overview.'); expect(doc.tasks).toHaveLength(1);
  });
  it('reads a tender from PDF addresses on the server and stores it like any other', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    let seen = null;
    FROM_LINKS = async urls => { seen = urls; return { ok: true, tender: { title: 'Smart Class Korba', bidNo: 'GEM/2026/B/9', department: 'Tribal Welfare', closing: '2099-03-10', estimatedValue: 5000000, summary: 'x', brief: { overview: 'Panels.', eligibility: { vendor: [{ criterion: 'GST', requirement: 'x' }], oem: [], either: [] }, conflicts: [{ topic: 'Payment', detail: 'd' }] }, scope: [{ kind: 'scope', ok: true, title: 'Scope' }] } }; };
    let r = await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_from_links', arguments: { urls: ['https://bidplus.gem.gov.in/a.pdf'], bidNo: 'GEM/2026/B/8405830', closing: '2099-04-20' } } });
    expect(r.body.result.isError).toBeUndefined(); expect(seen).toEqual(['https://bidplus.gem.gov.in/a.pdf']);
    expect(r.body.result.content[0].text).toContain('Added the project'); expect(r.body.result.content[0].text).toContain('vendor 1');
    const doc = mem.get('main'); expect(doc.projects[0]).toMatchObject({ name: 'Smart Class Korba', pipeline: 'gem', value: 5000000 }); expect(doc.projects[0].tender).toMatchObject({ bidNo: 'GEM/2026/B/8405830', closing: '2099-04-20' }); expect(doc.tasks[0].due).toBe('2099-04-18');
    FROM_LINKS = async () => ({ ok: false, error: 'Only https addresses on gem.gov.in can be read (not https://evil.com/a.pdf).' });
    r = await call(tok, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_tender_from_links', arguments: { urls: ['https://evil.com/a.pdf'] } } });
    expect(r.body.result.isError).toBe(true); expect(r.body.result.content[0].text).toContain('gem.gov.in'); expect(mem.get('main').projects).toHaveLength(1);
  });
  it('lists projects and adds a task kept 2 days before the bid closes', async () => {
    const { t } = await connect(); const tok = t.body.access_token;
    await call(tok, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_tender_project', arguments: { name: 'Smart Class Korba', bidNo: 'GEM/2099/B/1', closing: '2099-06-10', overview: 'x' } } });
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
});
