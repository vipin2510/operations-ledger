// Operations Ledger — meeting processor.
// POST /api/meeting { title, agenda, transcript, context:{today, people} }
//   → { summary: "...", tasks: [{ title, assignee, due }] }
//
// Uses Claude Haiku (claude-haiku-4-5) with prompt caching on the stable
// system+tool prefix, and a forced tool call for structured output.
//
// Env: ANTHROPIC_API_KEY (server-side only).

import { requireGate } from './_google.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set on the server.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); } }
  const transcript = (body && body.transcript || '').toString();
  if (!transcript.trim()) return res.status(400).json({ error: 'Missing "transcript".' });
  if (transcript.length > 60000) return res.status(413).json({ error: 'Transcript too long (max ~60k characters).' });

  const ctx = (body && body.context) || {};
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const people = Array.isArray(ctx.people) ? ctx.people.slice(0, 50) : [];

  // Stable prefix (system + tool) is cached; only the per-meeting user text varies.
  const system = [
    {
      type: 'text',
      text: `You process meeting transcripts or rough notes for an operations/sales team in Chhattisgarh, India (mixed Hindi + English is common). Call the record_meeting tool with: (1) a concise summary — 3-6 bullet-style lines of the key decisions and outcomes, plain text with newlines; and (2) the concrete action items as tasks.

For each task: a short imperative title; the owner in "assignee" if a person is named or clearly implied (match to the known people list when possible, else their name, else empty); and a due date in YYYY-MM-DD in "due" if a deadline/timeframe is mentioned (resolve relative dates like "next week"/"by Friday" against today's date), else empty. Only extract real action items — do not invent tasks. If there are none, return an empty tasks array.`,
      cache_control: { type: 'ephemeral' },
    },
  ];

  const tool = {
    name: 'record_meeting',
    description: 'Record the meeting summary and its action items.',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              assignee: { type: ['string', 'null'] },
              due: { type: ['string', 'null'] },
            },
            required: ['title'],
          },
        },
      },
      required: ['summary', 'tasks'],
    },
    cache_control: { type: 'ephemeral' },
  };

  const userText = `Today's date: ${today}.
Known people: ${people.length ? people.join(', ') : '(none provided)'}.
Meeting title: ${body.title || '(untitled)'}.
Agenda: ${body.agenda || '(none)'}.

Transcript / notes:
${transcript}`;

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 2048,
        system,
        tools: [tool],
        tool_choice: { type: 'tool', name: 'record_meeting' },
        messages: [{ role: 'user', content: userText }],
      }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      return res.status(502).json({ error: `Anthropic HTTP ${r.status} ${detail.slice(0, 300)}` });
    }
    const data = await r.json();
    const block = Array.isArray(data.content) && data.content.find(b => b.type === 'tool_use');
    if (!block) return res.status(502).json({ error: 'No structured output returned.' });
    const out = block.input || {};
    return res.status(200).json({
      summary: String(out.summary || ''),
      tasks: Array.isArray(out.tasks) ? out.tasks.filter(t => t && t.title) : [],
    });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
