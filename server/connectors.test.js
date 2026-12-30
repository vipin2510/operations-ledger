import { describe, it, expect, vi, beforeEach } from 'vitest';

const mem = new Map();
vi.mock('./store.js', () => ({
  readRow: async (id, fb) => (mem.has(id) ? JSON.parse(JSON.stringify(mem.get(id))) : fb),
  writeRow: async (id, d) => { mem.set(id, JSON.parse(JSON.stringify(d))); },
  withLock: (id, fn) => fn(),
}));
let USER = { email: 'me@x.com', name: 'Me', perms: { users: false } };
vi.mock('./gate.js', () => ({ requireGate: async req => { req.user = USER; return true; }, loadAccess: async () => JSON.parse(JSON.stringify(mem.get('access') || { users: [], roles: {}, chains: {} })), saveAccess: async a => { mem.set('access', JSON.parse(JSON.stringify(a))); } }));
const { default: handler, googleCallback } = await import('./routes/connectors.js');
const { signState, readState } = await import('./connectors.js');

const res = () => { const r = { code: 200, body: null, to: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, redirect(c, u) { r.code = c; r.to = u; return r; } }; return r; };
const req = (o = {}) => ({ headers: { host: 'app.test', 'x-forwarded-proto': 'https' }, query: {}, ...o });

beforeEach(() => {
  mem.clear(); USER = { email: 'me@x.com', name: 'Me', perms: { users: false } };
  process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'csecret'; delete process.env.PUBLIC_URL;
});

describe('signed state', () => {
  it('round-trips, and rejects tampering, a wrong secret and expiry', () => {
    const s = signState('a@x.com', 'k', 1000, 5000);
    expect(readState(s, 'k', 2000)).toBe('a@x.com');
    expect(readState(s, 'other', 2000)).toBeNull();
    expect(readState(s, 'k', 7000)).toBeNull();
    expect(readState(s.replace(/.$/, c => (c === 'A' ? 'B' : 'A')), 'k', 2000)).toBeNull();
    expect(readState('garbage', 'k')).toBeNull();
  });
});

describe('connectors route', () => {
  it('says Google connect is unavailable until the client secret is set', async () => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    let r = res(); await handler(req({ method: 'GET' }), r); expect(r.body.google).toMatchObject({ available: false, connected: false });
    r = res(); await handler(req({ method: 'POST', body: { action: 'google-start' } }), r); expect(r.code).toBe(400);
  });
  it('google-start returns a Google consent URL with calendar scope, offline access and a signed state', async () => {
    const r = res(); await handler(req({ method: 'POST', body: { action: 'google-start' } }), r);
    const u = new URL(r.body.url);
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(u.searchParams.get('scope')).toContain('calendar.events'); expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.test/api/connectors/google/callback');
    expect(readState(u.searchParams.get('state'), 'csecret')).toBe('me@x.com');
  });
  it('the callback stores the token for the user in the state, and the token never reaches the browser', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ access_token: 'a', refresh_token: 'RT-secret', scope: 'openid email https://www.googleapis.com/auth/calendar.events', id_token: 'x.' + Buffer.from(JSON.stringify({ email: 'me@gmail.com' })).toString('base64url') + '.y' }) }));
    const state = signState('me@x.com', 'csecret');
    let r = res(); await googleCallback(req({ query: { code: 'c', state } }), r);
    expect(r.to).toBe('/connectors?connected=google');
    expect(mem.get('connectors')['me@x.com'].google.refreshToken).toBe('RT-secret');
    r = res(); await handler(req({ method: 'GET' }), r);
    expect(r.body.google).toMatchObject({ connected: true, account: 'me@gmail.com' });
    expect(JSON.stringify(r.body)).not.toContain('RT-secret');
  });
  it('the callback refuses a bad/expired state and a missing calendar grant', async () => {
    let r = res(); await googleCallback(req({ query: { code: 'c', state: 'nope' } }), r); expect(r.to).toMatch(/error=/);
    expect(mem.has('connectors')).toBe(false);
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ access_token: 'a', refresh_token: 'r', scope: 'openid email' }) }));
    r = res(); await googleCallback(req({ query: { code: 'c', state: signState('me@x.com', 'csecret') } }), r); expect(r.to).toMatch(/error=/);
    expect(mem.has('connectors')).toBe(false);
  });
  it('disconnect removes only my connection; admins can see who is connected', async () => {
    mem.set('connectors', { 'me@x.com': { google: { refreshToken: 'a' } }, 'you@x.com': { google: { refreshToken: 'b' } } });
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    let r = res(); await handler(req({ method: 'GET', query: { all: '1' } }), r); expect(r.code).toBe(403);
    USER = { ...USER, perms: { users: true } };
    r = res(); await handler(req({ method: 'GET', query: { all: '1' } }), r); expect(Object.keys(r.body.people).sort()).toEqual(['me@x.com', 'you@x.com']);
    r = res(); await handler(req({ method: 'POST', body: { action: 'google-disconnect' } }), r); expect(r.body.ok).toBe(true);
    expect(Object.keys(mem.get('connectors'))).toEqual(['you@x.com']);
  });
});

describe('WhatsApp number', () => {
  const seed = () => mem.set('access', { users: [{ email: 'me@x.com', name: 'Me', role: 'intern' }, { email: 'you@x.com', name: 'You', role: 'intern' }], roles: {}, chains: {} });
  const post = async (body, user) => { if (user) USER = user; const r = res(); await handler(req({ method: 'POST', body }), r); return r; };
  it('connects with just your number: 10 digits become +91…', async () => {
    seed();
    let r = await post({ action: 'whatsapp-save', phone: '98765 43210' });
    expect(r.code).toBe(200); expect(r.body.phone).toBe('+919876543210');
    expect(mem.get('access').users[0].phone).toBe('+919876543210');
    r = res(); await handler(req({ method: 'GET' }), r); expect(r.body.whatsapp.phone).toBe('+919876543210');
    r = await post({ action: 'whatsapp-save', phone: '+91 98765-43210' }); expect(r.body.phone).toBe('+919876543210');
    r = await post({ action: 'whatsapp-save', phone: '12' }); expect(r.code).toBe(400);
  });
  it('disconnects', async () => {
    seed(); await post({ action: 'whatsapp-save', phone: '9876543210' });
    const r = await post({ action: 'whatsapp-remove' }); expect(r.code).toBe(200);
    expect(mem.get('access').users[0].phone).toBe('');
  });
  it('the number and the Contacts entry are one: saving creates / updates the contact, removing clears it', async () => {
    seed(); mem.set('main', { people: [{ id: 'p1', name: 'You', phone: '', email: '', role: 'x', note: '' }], projects: [], tasks: [] });
    await post({ action: 'whatsapp-save', phone: '9876543210' });                       // Me: no contact yet → one is made
    let people = mem.get('main').people;
    expect(people.find(p => p.name === 'Me')).toMatchObject({ phone: '+919876543210', email: 'me@x.com' });
    await post({ action: 'whatsapp-save', email: 'you@x.com', phone: '9123456789' }, { email: 'me@x.com', name: 'Me', perms: { users: true } });
    people = mem.get('main').people; expect(people.filter(p => p.name === 'You')).toHaveLength(1); expect(people.find(p => p.name === 'You').phone).toBe('+919123456789');
    await post({ action: 'whatsapp-remove' });
    expect(mem.get('main').people.find(p => p.name === 'Me').phone).toBe('');
  });
  it('only an admin can set somebody else’s number', async () => {
    seed();
    let r = await post({ action: 'whatsapp-save', email: 'you@x.com', phone: '9123456789' }); expect(r.code).toBe(403);
    r = await post({ action: 'whatsapp-save', email: 'you@x.com', phone: '9123456789' }, { email: 'me@x.com', name: 'Me', perms: { users: true } });
    expect(r.code).toBe(200); expect(mem.get('access').users[1].phone).toBe('+919123456789');
    r = await post({ action: 'whatsapp-save', email: 'nobody@x.com', phone: '9123456789' }); expect(r.code).toBe(404);
    r = res(); await handler(req({ method: 'GET', query: { all: '1' } }), r); expect(r.body.whatsapp).toEqual({ 'you@x.com': '+919123456789' });
  });
});
