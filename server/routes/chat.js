// Operations Ledger — conversational assistant.
// POST /api/chat { messages:[{role:'user'|'assistant', content}], context:{ today, pipelines, projects, tasks, meetings, people } }
//   → { reply: "short, speakable answer", actions: [ ...ledger actions the client should apply ] }
//
// The server is stateless: the client sends the recent conversation and a compact snapshot of the ledger
// every turn. Structured output comes from a forced tool call (same provider switch as /api/voice).

import { requireGate } from '../gate.js';
import { callLLM } from './voice.js';

const ACTION_PROPS = {
  action: { type: 'string', enum: ['add_project', 'add_task', 'add_report', 'add_meeting', 'complete_task', 'update_task', 'delete_task', 'log_followup'] },
  stage: { type: ['string', 'null'], enum: ['prep', 'submitted', 'review', 'query', 'done', 'dropped', null] },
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
    approvals: Array.isArray(ctx.approvals) ? ctx.approvals.slice(0, 40) : [],
    contacts: Array.isArray(ctx.people) ? ctx.people.slice(0, 60) : [],
    above: Array.isArray(ctx.above) ? ctx.above.slice(0, 40).map(n => clip(n, 80)) : [],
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
- Action types: add_project (name, pipeline key, client, firm, value in rupees: "5 lakh"=500000 "2 cr"=20000000, contact, assignee, notes); add_task (title, assignee, due, priority, and targetProject = an exact project name from the snapshot when the task belongs to a project); add_meeting (title, datetime as YYYY-MM-DDTHH:mm in India time, location, attendees as an array of names); complete_task (title = an exact open task title from the snapshot); update_task (title = the exact title of the open task being changed, plus ONLY the fields that change: newTitle, assignee, due as YYYY-MM-DD, priority, targetProject); delete_task (title = the exact title of the open task to remove for good); add_report (text) — when the user says what work they did or are doing ("maine DRM ko call kiya", "just finished the proposal") or asks to add something to their daily report, add it with text = one clear first-person sentence in the user's own language, and confirm briefly.
- FOLLOW-UPS (GeM verification, STQC certificate, copyright… — a follow-up chain per office) are listed in "approvals" (title, kind, owner = optional chain owner, authority, followUps = the open follow-ups each with text, date and who it is with; documents to arrange are follow-ups too, "Get <document>"). Answer questions about them from the snapshot ("STQC ka status?", "kiske paas kya atka hai?", "kaun se papers baaki hain?", "aaj kaun se follow-up hain?"). There is no log: a follow-up is simply ticked when it is done. When the user says one is done ("STQC ka test report mil gaya", "GeM helpdesk ko call kar liya"), use log_followup: title = the exact chain title, text = a few words naming the follow-up that is done, in the user\u2019s words (e.g. "test report"), optionally due = a NEW follow-up date as YYYY-MM-DD if the user says when to follow up next (it is added as a follow-up). Never create or delete chains from chat.
- The ledger has no "steps" or stages: all work is tasks. "Next step", "follow up", "do X by Friday" for a project all mean add_task with targetProject.
- TASKS: every task has an OWNER (whoever creates it — that's the signed-in user, automatically) and one or more ASSIGNEES (who it is given to). A due date is needed.
  1. Assignee: by default the signed-in user ("${clip(ctx.me, 80) || 'Myself'}") — if the user didn't say who it is for, assume themselves and do NOT ask. If they name people, assignee = those people; several people are fine (put the first in "assignee" and the others in "attendees").
  2. Who can be assigned: anyone in "team" (organisation members this user may assign to), anyone in "contacts" (the People list), or a brand-new person the user names (they get added to People automatically — just mention it briefly, e.g. "Rakesh naya hai, People mein add kar diya"). Match names loosely and use the exact spelling from the lists when it exists.
  3. NEVER assign someone listed in "above" (they rank above this user) — say you can't assign to them directly and ask whom else.
  4. If they didn't say WHEN it is due, ask "Kab tak due rakhun?" and add nothing yet.
  Only when you have the title and a due date, add the task with due as YYYY-MM-DD. Use the earlier turns: if the user is answering your question, combine it with the task they asked for before and add it now.
- DELETING A TASK: "delete", "remove", "hata do", "mita do" a task means delete_task — it is NOT complete_task. Never mark a task done when the user asked to delete it, and never delete when they only said it is finished (that is complete_task). Deleting cannot be undone, so find the nearest open task like for editing, name it and ask "Hata dun?" with NO actions; only after they confirm (haan / yes / kar do) return delete_task with the exact title. If they already named the exact task and clearly said to delete it, you may delete right away.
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
