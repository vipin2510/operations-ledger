// AI settings that an admin can change from the app: which provider, the model name per provider, and the API keys.
// Stored as one row ('settings') next to the ledger. Keys are write-only: they are never sent back to the browser.
// Anything not set here falls back to the server environment (LLM_PROVIDER, GEMINI_API_KEY, GEMINI_LLM_MODEL, …).
import { readRow, writeRow, withLock } from './store.js';

export const PROVIDERS = ['gemini', 'openai', 'anthropic'];
export const DEFAULT_MODELS = { gemini: 'gemini-3.5-flash-lite', openai: 'gpt-4o-mini', anthropic: 'claude-opus-4-8' };
const ENV_KEY = { gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], openai: ['OPENAI_API_KEY'], anthropic: ['ANTHROPIC_API_KEY'] };
const ENV_MODEL = { gemini: 'GEMINI_LLM_MODEL', openai: 'OPENAI_LLM_MODEL', anthropic: 'ANTHROPIC_LLM_MODEL' };

let cache = null;
export const invalidateSettings = () => { cache = null; };

const clean = s => {
  const o = s && typeof s === 'object' ? s : {};
  return {
    provider: PROVIDERS.includes(o.provider) ? o.provider : '',
    models: Object.fromEntries(PROVIDERS.map(p => [p, String((o.models && o.models[p]) || '').trim().slice(0, 100)])),
    keys: Object.fromEntries(PROVIDERS.map(p => [p, String((o.keys && o.keys[p]) || '').trim().slice(0, 400)])),
  };
};

export async function loadSettings() {
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  let value;
  try { value = clean(await withLock('settings', () => readRow('settings', null))); } catch { value = clean(null); }
  cache = { at: Date.now(), value };
  return value;
}

export async function saveSettings(patch) {
  const next = await withLock('settings', async () => {
    const cur = clean(await readRow('settings', null));
    const inc = patch && typeof patch === 'object' ? patch : {};
    if ('provider' in inc) cur.provider = PROVIDERS.includes(inc.provider) ? inc.provider : '';
    for (const p of PROVIDERS) {
      if (inc.models && p in inc.models) cur.models[p] = String(inc.models[p] || '').trim().slice(0, 100);
      // keys: a non-empty string replaces; null clears; undefined / '' keeps what is there.
      if (inc.keys && inc.keys[p] === null) cur.keys[p] = '';
      else if (inc.keys && typeof inc.keys[p] === 'string' && inc.keys[p].trim()) cur.keys[p] = inc.keys[p].trim().slice(0, 400);
    }
    await writeRow('settings', cur);
    return cur;
  });
  invalidateSettings();
  return next;
}

// The effective configuration for one LLM call: panel value first, then the environment, then the default.
export async function llmConfig() {
  const s = await loadSettings();
  const provider = s.provider || (process.env.LLM_PROVIDER || 'openai').toLowerCase().replace('google', 'gemini');
  const p = PROVIDERS.includes(provider) ? provider : 'openai';
  const envKey = ENV_KEY[p].map(n => process.env[n]).find(Boolean) || '';
  return { provider: p, key: s.keys[p] || envKey, model: s.models[p] || process.env[ENV_MODEL[p]] || DEFAULT_MODELS[p] };
}

// What the admin panel may see: never a key, only whether one exists and where it comes from.
export async function publicSettings() {
  const s = await loadSettings();
  const cfg = await llmConfig();
  return {
    provider: s.provider, activeProvider: cfg.provider, defaults: DEFAULT_MODELS,
    models: s.models,
    keys: Object.fromEntries(PROVIDERS.map(p => [p, s.keys[p] ? 'panel' : (ENV_KEY[p].some(n => process.env[n]) ? 'env' : '')])),
  };
}
