import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./store.js', () => {
  let row = null;
  return {
    readRow: async () => row,
    writeRow: async (_id, data) => { row = JSON.parse(JSON.stringify(data)); },
    withLock: (_id, fn) => Promise.resolve().then(fn),
    __reset: () => { row = null; },
  };
});
const store = await import('./store.js');
const { saveSettings, llmConfig, publicSettings, invalidateSettings } = await import('./settings.js');

describe('AI settings', () => {
  beforeEach(() => {
    store.__reset(); invalidateSettings();
    delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY; delete process.env.GEMINI_LLM_MODEL; delete process.env.OPENAI_API_KEY;
    process.env.LLM_PROVIDER = 'gemini';
  });

  it('falls back to the environment, then to the cheapest default model', async () => {
    process.env.GEMINI_API_KEY = 'env-key';
    expect(await llmConfig()).toEqual({ provider: 'gemini', key: 'env-key', model: 'gemini-3.5-flash-lite' });
    process.env.GEMINI_LLM_MODEL = 'from-env';
    invalidateSettings();
    expect((await llmConfig()).model).toBe('from-env');
  });
  it('panel values win over the environment', async () => {
    process.env.GEMINI_API_KEY = 'env-key';
    await saveSettings({ provider: 'openai', models: { openai: 'gpt-x' }, keys: { openai: 'sk-panel' } });
    expect(await llmConfig()).toEqual({ provider: 'openai', key: 'sk-panel', model: 'gpt-x' });
  });
  it('never exposes a key, only where it comes from', async () => {
    process.env.GEMINI_API_KEY = 'env-key';
    await saveSettings({ keys: { openai: 'sk-secret-123' } });
    const pub = await publicSettings();
    expect(JSON.stringify(pub)).not.toMatch(/sk-secret|env-key/);
    expect(pub.keys).toEqual({ gemini: 'env', openai: 'panel', anthropic: '' });
  });
  it('a blank key keeps the old one; null clears it; unknown providers are ignored', async () => {
    await saveSettings({ keys: { gemini: 'k1' } });
    await saveSettings({ keys: { gemini: '  ' }, provider: 'bogus' });
    expect((await llmConfig()).key).toBe('k1');
    expect((await publicSettings()).provider).toBe('');
    await saveSettings({ keys: { gemini: null } });
    expect((await llmConfig()).key).toBe('');
  });
});
