// Operations Ledger — conversational assistant.
// POST /api/chat { messages:[{role:'user'|'assistant', content}], context:{ today, pipelines, projects, tasks, meetings, people } }
//   → { reply: "short, speakable answer", actions: [ ...ledger actions the client should apply ] }
//
// The server is stateless: the client sends the recent conversation and a compact snapshot of the ledger
// every turn. Structured output comes from a forced tool call (same provider switch as /api/voice).

import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';

const ACTION_PROPS = {
  action: { type: 'string', enum: ['add_project', 'add_task', 'add_report', 'add_meeting', 'complete_task', 'update_task'] },
  text: { type: ['string', 'null'] },
  pipeline: { type: ['string', 'null'] },
  name: { type: ['string', 'null'] },
  client: { type: ['string', 'null'] },
  firm: { type: ['string', 'null'] },
  value: { type: ['number', 'null'] },
  contact: { type: ['string', 'null'] },
  assignee: { type: ['string', 'null'] },
  notes: { type: ['string', 'null'] },
  targetProject: { type: ['string', 'null'] },
  newTitle: { type: ['string', 'null'] },
  title: { type: ['string', 'null'] },
  due: { type: ['string', 'null'] },
  priority: { type: ['string', 'null'], enum: ['high', 'normal', 'low', null] },
  datetime: { type: ['string', 'null'] },
  location: { type: ['string', 'null'] },
  attendees: { type: ['array', 'null'], items: { type: 'string' } },
};

const TOOL = {
  name: 'respond',
  description: 'Reply to the user and optionally change the ledger.',
  input_schema: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: 'What you say back. 1-3 short sentences, plain text, no markdown.' },
      actions: { type: 'array', items: { type: 'object', properties: ACTION_PROPS, required: ['action'] } },
    },
    required: ['reply', 'actions'],
  },
};

const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

// Keep only valid, alternating turns that start and end with the user.
function cleanMessages(raw) {
  const out = [];
  for (const m of Array.isArray(raw) ? raw.slice(-16) : []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = clip(m.content, 2000).trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n' + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  while (out.length && out[out.length - 1].role !== 'user') out.pop();
  return out;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!(await requireGate(req, res))) return;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const messages = cleanMessages(body.messages);
  if (!messages.length) return res.status(400).json({ error: 'Missing "messages".' });

  const ctx = body.context && typeof body.context === 'object' ? body.context : {};
  const today = clip(ctx.today, 10) || new Date().toISOString().slice(0, 10);
  let snapshot = JSON.stringify({
    pipelines: ctx.pipelines || {},
    projects: Array.isArray(ctx.projects) ? ctx.projects.slice(0, 150) : [],
    openTasks: Array.isArray(ctx.tasks) ? ctx.tasks.slice(0, 80) : [],
    meetings: Array.isArray(ctx.meetings) ? ctx.meetings.slice(0, 20) : [],
    contacts: Array.isArray(ctx.people) ? ctx.people.slice(0, 60) : [],
    team: Array.isArray(ctx.team) ? ctx.team.slice(0, 60).map(n => clip(n, 80)) : [],
  });
  if (snapshot.length > 60000) snapshot = snapshot.slice(0, 60000);

  const plus = n => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekday = new Date(today + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const system = `You are the voice assistant inside "Operations Ledger", a project/CRM tool for an operations & sales team in Chhattisgarh, India. The user talks to you; your reply is spoken aloud, so keep it short and natural.

Today is ${today} (${weekday}). Resolve every relative date to YYYY-MM-DD counting from today: "aaj"/"today" = ${today}, "kal"/"tomorrow" = ${plus(1)}, "parso" = ${plus(2)}, "7 din baad"/"in seven days"/"a week from now" = ${plus(7)}, "N din baad" = today + N days. Weekday names mean the next such day after today. Never output a date in the past.

You can (1) answer questions about the ledger using the snapshot below, and (2) change it through the "actions" list. Always answer by calling the respond tool.

The user may ask for SEVERAL things in one message ("add a project X, a task Y for Friday, a meeting tomorrow 4pm, and note it in my report"). Return one action per request, in the order asked — up to 8 — and confirm them all in one short reply.

Rules:
- Reply in the user's language: English, Hindi (Devanagari), or Hinglish — mirror what they used.
- 1-3 short sentences. No markdown, no lists, no emojis. Say amounts naturally ("5 lakh", "2 crore").
- Only use facts from the snapshot. If something isn't there, say so — never invent projects, numbers or dates.
- Only add actions when the user clearly asks for a change. For questions, return an empty actions array.
- Action types: add_project (name, pipeline key, client, firm, value in rupees: "5 lakh"=500000 "2 cr"=20000000, contact, assignee, notes); add_task (title, assignee, due, priority, and targetProject = an exact project name from the snapshot when the task belongs to a project); add_meeting (title, datetime as YYYY-MM-DDTHH:mm in India time, location, attendees as an array of names); complete_task (title = an exact open task title from the snapshot); update_task (title = the exact title of the open task being changed, plus ONLY the fields that change: newTitle, assignee, due as YYYY-MM-DD, priority, targetProject); add_report (text) — when the user says what work they did or are doing ("maine DRM ko call kiya", "just finished the proposal") or asks to add something to their daily report, add it with text = one clear first-person sentence in the user's own language, and confirm briefly.
- The ledger has no "steps" or stages: all work is tasks. "Next step", "follow up", "do X by Friday" for a project all mean add_task with targetProject.
- TASKS NEED AN ASSIGNEE AND A DUE DATE. Work can only be assigned to someone in "team" (the organisation members this user is allowed to assign to — people ranked above them are deliberately left out, so if they name someone not in the list, say you can't assign to that person) — match the name loosely against that list and use the exact name from it. Before you add a task:
  1. A new task goes to the signed-in user by default. If the user didn't say WHO it is for, assume it is for them (assignee = "${clip(ctx.me, 80) || 'Myself'}") and do NOT ask. Only use someone else when they name that person. If they say "me"/"mujhe"/"mere liye"/"myself", that means the signed-in user — use the name "${clip(ctx.me, 80) || 'Myself'}" as the assignee.
  2. If they didn't say WHEN it is due, ask "Kab tak due rakhun?" and add nothing yet.
  Only when you have the title and a due date (and a person from "team"), add the task with due as YYYY-MM-DD. If the person they name is not in "team", say so and ask who else — never assign outside the team. The same applies to a task attached to a project ("follow up for X").
  Use the earlier turns of the conversation: if the user is answering your question, combine it with the task they asked for before, and add it now.
- EDITING A TASK: the user's wording of the task will rarely match exactly ("mere xyz task ka due badal do"). Find the NEAREST open task in openTasks by meaning (loose, partial, Hindi/English mix are all fine). Do not ask them to repeat the exact title.
  1. First turn: name the task you think they mean and the change, and ask for a yes — e.g. "Mujhe 'Follow-up for payment from senior DFM' mila. Iska due Friday kar dun?" — with NO actions yet. If two tasks are about equally close, list those two (short) and ask which one.
  2. When they say yes / haan / kar do / ok (or just confirm in any form), return update_task with the exact title and only the changed fields, and say briefly what you changed.
  3. If they already named the exact task AND clearly said to go ahead, you may update right away.
  4. If nothing in openTasks is even close, say so. Assignee changes only to someone in "team".
- If a project name is ambiguous or unknown, ask a short clarifying question instead of guessing, with no actions.
- After making changes, say briefly what you did.

LEDGER SNAPSHOT (JSON):
${snapshot}`;

  try {
    const out = await callLLM(system, messages, TOOL);
    const actions = Array.isArray(out && out.actions) ? out.actions.filter(a => a && a.action).slice(0, 8) : [];
    return res.status(200).json({ reply: clip(out && out.reply, 1200) || 'Done.', actions });
  } catch (e) {
    return res.status(502).json({ error: 'Assistant failed: ' + e.message });
  }
}
