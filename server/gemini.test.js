import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callLLM, toGeminiSchema } from './routes/voice.js';

const TOOL = { name: 'respond', description: 'd', input_schema: { type: 'object', properties: {
  reply: { type: 'string' },
  actions: { type: 'array', items: { type: 'object', properties: { action: { type: 'string', enum: ['add_task'] }, due: { type: ['string', 'null'] }, priority: { type: ['string', 'null'], enum: ['high', 'low', null] } }, required: ['action'] } },
}, required: ['reply', 'actions'] } };

describe('Gemini provider', () => {
  beforeEach(() => { process.env.LLM_PROVIDER = 'gemini'; process.env.GEMINI_API_KEY = 'test-key'; delete process.env.GEMINI_LLM_MODEL; });

  it('turns JSON-schema nullables into Gemini’s OpenAPI form', () => {
    const s = toGeminiSchema(TOOL.input_schema);
    const p = s.properties.actions.items.properties;
    expect(p.due).toEqual({ type: 'string', nullable: true });
    expect(p.priority).toEqual({ type: 'string', nullable: true, enum: ['high', 'low'] });
    expect(p.action).toEqual({ type: 'string', enum: ['add_task'] });
    expect(JSON.stringify(s)).not.toContain('"null"');
  });
  it('sends system + turns with a forced function call, the key in a header, and returns the call args', async () => {
    let seen;
    globalThis.fetch = vi.fn(async (url, opts) => {
      seen = { url: String(url), headers: opts.headers, body: JSON.parse(opts.body) };
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ functionCall: { name: 'respond', args: { reply: 'Done', actions: [] } } }] } }] }) };
    });
    const out = await callLLM('SYS', [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'add task' }], TOOL);
    expect(out).toEqual({ reply: 'Done', actions: [] });
    expect(seen.url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(seen.url).not.toContain('test-key');                      // never in the URL
    expect(seen.headers['x-goog-api-key']).toBe('test-key');
    expect(seen.body.systemInstruction.parts[0].text).toBe('SYS');
    expect(seen.body.contents.map(c => c.role)).toEqual(['user', 'model', 'user']);
    expect(seen.body.toolConfig.functionCallingConfig).toEqual({ mode: 'ANY', allowedFunctionNames: ['respond'] });
  });
  it('explains a missing key, and surfaces API errors', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY;
    await expect(callLLM('s', 'x', TOOL)).rejects.toThrow(/Gemini API key/);
    process.env.GEMINI_API_KEY = 'k';
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 400, text: async () => 'bad request' }));
    await expect(callLLM('s', 'x', TOOL)).rejects.toThrow(/Gemini HTTP 400/);
  });
});
