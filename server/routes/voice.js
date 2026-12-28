// Operations Ledger — voice endpoint
// POST /api/voice  (JSON body)
//
//   { mode: "command_text", text, context: {...} } → { text, action: { ... } }
//   { mode: "notes", text, pipeline, context }       → { projects: [...] }
//
// Speech-to-text and text-to-speech happen entirely in the browser (SpeechRecognition / speechSynthesis);
// this endpoint only ever receives text. Audio uploads are not accepted.
// The language model is chosen with LLM_PROVIDER (openai | anthropic | gemini) — see callLLM below.

import { requireGate } from '../gate.js';
import { llmConfig } from '../settings.js';


const PIPELINES = {
  ai:       { label: 'AI Solutions',  stages: ['lead','meeting','proposal','followup','approved','delivered','paid'] },
  gem:      { label: 'GeM Tenders',   stages: ['tender','docs','submitted','wo','supply','paid','reconciled','suppliers_paid'] },
  training: { label: 'Training Dept', stages: ['lead','scoping','proposal','confirmed','setup','delivered','certified','paid'] },
};

export default async function handler(req, res) {
  // CORS (same-origin in practice; harmless to allow)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Missing JSON body.' });

  const mode = body.mode;

  // ---- Notes → projects (text in, no audio) ----
  if (mode === 'notes') {
    const notes = (body.text || '').toString();
    if (!notes.trim()) return res.status(400).json({ error: 'Missing "text" (notes to extract from).' });
    if (notes.length > 20000) return res.status(413).json({ error: 'Notes too long (max ~20k characters).' });
    try {
      const projects = await extractProjects(notes, body.pipeline, body.context || {});
      return res.status(200).json({ projects });
    } catch (e) {
      return res.status(502).json({ error: 'Notes extraction failed: ' + e.message });
    }
  }

  // Command from text already transcribed client-side (e.g. browser live voice chat).
  if (mode === 'command_text') {
    const text = (body.text || '').toString();
    if (!text.trim()) return res.status(400).json({ error: 'Missing "text".' });
    try {
      const action = await interpret(text, body.context || {});
      return res.status(200).json({ text, action });
    } catch (e) {
      return res.status(502).json({ error: 'Command understanding failed: ' + e.message, text });
    }
  }

  return res.status(400).json({ error: 'Unknown mode: ' + mode + '. Send text (modes: command_text, notes); speech is transcribed in the browser.' });
}

/* ───────────────────────── COMMAND → ACTION (Claude) ───────────────────────── */
async function interpret(transcript, context) {
  const today = context.today || new Date().toISOString().slice(0, 10);
  const projects = Array.isArray(context.projects) ? context.projects.slice(0, 200) : [];
  const projectList = projects.map(p => `- "${p.name}" (${p.pipeline})`).join('\n') || '(none yet)';
  const stageHelp = Object.entries(PIPELINES)
    .map(([k, v]) => `${k} (${v.label}): ${v.stages.join(', ')}`).join('\n');

  const system = `You convert a spoken instruction about a sales/operations ledger into ONE structured action by calling the ledger_action tool.

Today's date is ${today}. Resolve relative dates ("next week", "Friday", "in 3 days") to an absolute YYYY-MM-DD.

Pipelines and their stage ids:
${stageHelp}

Existing projects (match the spoken name to the closest one; copy its exact name into targetProject):
${projectList}

Rules:
- "add / create / new project/tender/training" → action "add_project". Infer pipeline: tenders/GeM → gem; training/workshop/course → training; otherwise ai. Extract name, client, firm, value (a plain number in rupees — "5 lakh" = 500000, "2 cr" = 20000000), contact, assignee, nextStep, nextDue, notes when present.
- "mark/set <stage> as done/in progress/pending for <project>" → action "update_stage". Put the stage id in "stage", status in "status", and the matched existing project name in "targetProject".
- "assign <project> to <person>" / "next step for <project> is ..." / "follow up ... by <date>" → action "set_next_step" with targetProject + assignee/nextStep/nextDue.
- If the instruction is unclear or not a ledger command → action "none".
- Always fill "summary" with a short human-readable description of what you are doing.
- Use null for any field you cannot determine.`;

  const tool = {
    name: 'ledger_action',
    description: 'Record the single structured action that matches the spoken instruction.',
    input_schema: {
      type: 'object',
      properties: {
        action:   { type: 'string', enum: ['add_project', 'update_stage', 'set_next_step', 'none'] },
        pipeline: { type: ['string', 'null'], enum: ['ai', 'gem', 'training', null] },
        name:     { type: ['string', 'null'] },
        client:   { type: ['string', 'null'] },
        firm:     { type: ['string', 'null'] },
        value:    { type: ['number', 'null'] },
        contact:  { type: ['string', 'null'] },
        assignee: { type: ['string', 'null'] },
        nextStep: { type: ['string', 'null'] },
        nextDue:  { type: ['string', 'null'] },
        notes:    { type: ['string', 'null'] },
        targetProject: { type: ['string', 'null'] },
        stage:    { type: ['string', 'null'] },
        status:   { type: ['string', 'null'], enum: ['pending', 'in_progress', 'done', null] },
        summary:  { type: 'string' },
      },
      required: ['action', 'summary'],
    },
  };

  return await callLLM(system, transcript, tool);
}

/* ───────────────────────── NOTES → PROJECTS (Claude) ───────────────────────── */
async function extractProjects(notes, defaultPipeline, context) {
  const def = ['ai', 'gem', 'training'].includes(defaultPipeline) ? defaultPipeline : 'ai';
  const today = context.today || new Date().toISOString().slice(0, 10);

  const system = `You read freeform notes (dictated voice notes, meeting notes, or brainstormed lists — possibly mixing Hindi and English) and extract the distinct projects / opportunities / deals mentioned, returning them via the extract_projects tool.

Today's date is ${today}. Resolve any relative dates to YYYY-MM-DD.

Guidance:
- One entry per distinct project/idea/opportunity. Don't merge unrelated items; don't invent items that aren't there.
- Keep "name" short and specific (the project/idea itself).
- If the notes group items under a department, ministry, or client (e.g. "Railways", "Forest", "Police"), put that in "client".
- Extract value (plain rupee number — "5 lakh" = 500000, "2 cr" = 20000000), contact person, assignee (owner on our side), nextStep, and nextDue when the notes mention them; otherwise null.
- pipeline: "gem" for GeM tenders/procurement, "training" for training/workshops/courses, otherwise "${def}". Default to "${def}" when unclear.
- Put any extra useful context for an item into "notes".`;

  const tool = {
    name: 'extract_projects',
    description: 'Return the list of distinct projects found in the notes.',
    input_schema: {
      type: 'object',
      properties: {
        projects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name:     { type: 'string' },
              client:   { type: ['string', 'null'] },
              firm:     { type: ['string', 'null'] },
              value:    { type: ['number', 'null'] },
              contact:  { type: ['string', 'null'] },
              assignee: { type: ['string', 'null'] },
              nextStep: { type: ['string', 'null'] },
              nextDue:  { type: ['string', 'null'] },
              notes:    { type: ['string', 'null'] },
              pipeline: { type: ['string', 'null'], enum: ['ai', 'gem', 'training', null] },
            },
            required: ['name'],
          },
        },
      },
      required: ['projects'],
    },
  };

  const out = await callLLM(system, notes, tool);
  if (!out || !Array.isArray(out.projects)) throw new Error('No projects extracted.');
  return out.projects;
}

/* ───────────────────────── LLM DISPATCH ─────────────────────────
   Structured tool call. Default provider = OpenAI (same key as Whisper,
   so one OPENAI_API_KEY runs the whole stack). Set LLM_PROVIDER=anthropic
   + ANTHROPIC_API_KEY to use Claude, or LLM_PROVIDER=gemini + GEMINI_API_KEY
   (optional GEMINI_LLM_MODEL, default gemini-3.5-flash-lite) to use Google Gemini. */
// `file` (optional): { mime, data (base64), name } — a PDF or an image the model should read along with the text.
export async function callLLM(system, userText, tool, file) {
  const cfg = await llmConfig();
  if (cfg.provider === 'anthropic') return callClaude(system, userText, tool, cfg, file);
  if (cfg.provider === 'gemini') return callGemini(system, userText, tool, cfg, file);
  return callOpenAIChat(system, userText, tool, cfg, file);
}

// Gemini's function-calling schema is an OpenAPI subset: no type arrays ("string"|"null") and no null inside enums.
export function toGeminiSchema(node) {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'type' && Array.isArray(v)) {
      const t = v.filter(x => x !== 'null');
      out.type = t[0] || 'string';
      if (v.includes('null')) out.nullable = true;
    } else if (k === 'enum' && Array.isArray(v)) out.enum = v.filter(x => x !== null);
    else if (k === 'properties' && v && typeof v === 'object') out.properties = Object.fromEntries(Object.entries(v).map(([n, sub]) => [n, toGeminiSchema(sub)]));
    else if (k === 'additionalProperties') continue;
    else out[k] = toGeminiSchema(v);
  }
  return out;
}

async function callGemini(system, userText, tool, { key, model }, file) {
  if (!key) throw new Error('No Gemini API key — an admin can add one under Settings.');
  const turns = Array.isArray(userText) ? userText : [{ role: 'user', content: userText }];
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((m, i) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }, ...(file && i === turns.length - 1 ? [{ inlineData: { mimeType: file.mime, data: file.data } }] : [])] })),
      tools: [{ functionDeclarations: [{ name: tool.name, description: tool.description, parameters: toGeminiSchema(tool.input_schema) }] }],
      toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [tool.name] } },
      generationConfig: { temperature: 0 },
    }),
  });
  if (!r.ok) { const d = await r.text().catch(() => ''); throw new Error(`Gemini HTTP ${r.status} ${d.slice(0, 300)}`); }
  const data = await r.json();
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const call = parts.find(p => p.functionCall);
  if (!call) throw new Error('No structured output returned.');
  return call.functionCall.args || {};
}

async function callOpenAIChat(system, userText, tool, { key, model }, file) {
  if (!key) throw new Error('No OpenAI API key — an admin can add one under Settings.');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [{ role: 'system', content: system }, ...(Array.isArray(userText) ? userText : [{ role: 'user', content: userText }]).map((m, i, all) => (file && i === all.length - 1
        ? { ...m, content: [{ type: 'text', text: String(m.content) }, file.mime === 'application/pdf' ? { type: 'file', file: { filename: file.name || 'tender.pdf', file_data: 'data:application/pdf;base64,' + file.data } } : { type: 'image_url', image_url: { url: 'data:' + file.mime + ';base64,' + file.data } }] }
        : m))],
      tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }],
      tool_choice: { type: 'function', function: { name: tool.name } },
    }),
  });
  if (!r.ok) { const d = await r.text().catch(() => ''); throw new Error(`OpenAI HTTP ${r.status} ${d.slice(0, 300)}`); }
  const data = await r.json();
  const call = data.choices && data.choices[0] && data.choices[0].message
    && data.choices[0].message.tool_calls && data.choices[0].message.tool_calls[0];
  if (!call) throw new Error('No structured output returned.');
  try { return JSON.parse(call.function.arguments); }
  catch { throw new Error('Could not parse structured output.'); }
}

async function callClaude(system, userText, tool, { key, model }, file) {
  if (!key) throw new Error('No Anthropic API key — an admin can add one under Settings.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system,
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
      messages: (Array.isArray(userText) ? userText : [{ role: 'user', content: userText }]).map((m, i, all) => (file && i === all.length - 1
        ? { ...m, content: [{ type: file.mime === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: file.mime, data: file.data } }, { type: 'text', text: String(m.content) }] }
        : m)),
    }),
  });
  if (!r.ok) { const d = await r.text().catch(() => ''); throw new Error(`Anthropic HTTP ${r.status} ${d.slice(0, 300)}`); }
  const data = await r.json();
  const block = Array.isArray(data.content) && data.content.find(b => b.type === 'tool_use');
  if (!block) throw new Error('No structured output returned.');
  return block.input;
}
