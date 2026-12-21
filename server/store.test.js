import { describe, it, expect, afterEach, vi } from 'vitest';
import { readRow, writeRow } from './store.js';

const ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SCHEMA', 'SUPABASE_TABLE'];
afterEach(() => { vi.unstubAllGlobals(); for (const k of ENV) delete process.env[k]; });

function fakeFetch(body = []) {
  const calls = [];
  vi.stubGlobal('fetch', async (url, init = {}) => { calls.push({ url, ...init }); return { ok: true, json: async () => body, text: async () => '' }; });
  return calls;
}

describe('store → Supabase schema', () => {
  it('ledgeop schema: reads/writes ledger_docs with the profile headers', async () => {
    Object.assign(process.env, { SUPABASE_URL: 'https://db.example/', SUPABASE_SERVICE_ROLE_KEY: 'k', SUPABASE_SCHEMA: 'ledgeop' });
    const calls = fakeFetch([{ data: { projects: [1] } }]);
    expect(await readRow('main', {})).toEqual({ projects: [1] });
    expect(calls[0].url).toBe('https://db.example/rest/v1/ledger_docs?id=eq.main&select=data');
    expect(calls[0].headers['Accept-Profile']).toBe('ledgeop');
    await writeRow('main', { a: 1 });
    expect(calls[1].url).toBe('https://db.example/rest/v1/ledger_docs');
    expect(calls[1].headers['Content-Profile']).toBe('ledgeop');
    expect(JSON.parse(calls[1].body)).toMatchObject({ id: 'main', data: { a: 1 } });
  });

  it('with no schema set it keeps using public.ops_ledger', async () => {
    Object.assign(process.env, { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k' });
    const calls = fakeFetch([]);
    expect(await readRow('main', 'fallback')).toBe('fallback');
    expect(calls[0].url).toBe('https://db.example/rest/v1/ops_ledger?id=eq.main&select=data');
    expect(calls[0].headers['Accept-Profile']).toBe('public');
  });
});
