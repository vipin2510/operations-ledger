import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signSession, readSession, isSession } from './session.js';

beforeEach(() => { process.env.SESSION_SECRET = 'test-secret'; delete process.env.GOOGLE_CLIENT_ID; });

describe('session token', () => {
  it('round-trips for 30 days, then expires', () => {
    const t = signSession('a@x.com', 1000);
    expect(isSession(t)).toBe(true);
    expect(readSession(t, 2000)).toBe('a@x.com');
    expect(readSession(t, 1000 + 29 * 86400000)).toBe('a@x.com');
    expect(readSession(t, 1000 + 31 * 86400000)).toBeNull();
  });
  it('rejects tampering and a different secret', () => {
    const t = signSession('a@x.com');
    const [p, s] = t.slice(4).split('.');
    const forged = 'ols.' + Buffer.from(JSON.stringify({ email: 'boss@x.com', x: Date.now() + 1e9 })).toString('base64url') + '.' + s;
    expect(readSession(forged)).toBeNull();
    expect(readSession('ols.' + p + '.' + s.slice(0, -2) + 'xx')).toBeNull();
    process.env.SESSION_SECRET = 'other';
    expect(readSession(t)).toBeNull();
  });
});

describe('gate accepts a session in place of a Google token', () => {
  it('lets a valid session through without calling Google, and refuses an expired one', async () => {
    process.env.GOOGLE_CLIENT_ID = 'cid';
    globalThis.fetch = vi.fn(async () => { throw new Error('must not call Google'); });
    const { verifyGate } = await import('./gate.js');
    const good = await verifyGate({ headers: { authorization: 'Bearer ' + signSession('a@x.com') } });
    expect(good).toEqual({ ok: true, email: 'a@x.com' });
    const old = await verifyGate({ headers: { authorization: 'Bearer ' + signSession('a@x.com', Date.now() - 40 * 86400000) } });
    expect(old.ok).toBe(false); expect(old.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
});
