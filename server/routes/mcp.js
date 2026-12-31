// The Claude connector endpoint: Model Context Protocol over Streamable HTTP (JSON replies). One signed-in person only —
// see server/mcp/oauth.js. POST /mcp takes JSON-RPC messages: initialize, tools/list, tools/call, ping.
import { read } from '../mcp/tokens.js';
import { mcpEnabled, isAllowed, baseUrl } from '../mcp/oauth.js';
import { TOOLS, toolsFor, callTool } from '../mcp/tools.js';
import { resolveUser } from '../gate.js';
import { signSession } from '../session.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'If add_tender_from_links cannot download a GeM PDF (the GeM site blocks automatic downloads at times), do not guess or invent the tender: ask the person to attach the PDF(s) in the chat, read them yourself and call add_tender_project. '
  + 'ledgeop is a project and operations tracker. Use add_tender_project to add a GeM tender once you have read its documents (fill the brief, eligibility split into vendor / OEM / either, marks, mismatches), list_projects to check what is already there, and add_task for follow-ups. For any other project call list_pipelines, pick the pipeline from it and use add_project; use create_pipeline only when the person asks for a new pipeline (section). Never invent figures: leave a field out when the tender does not say.'
  + ' Beyond tenders you can work with the rest of ledgeop as the signed-in person: summary, list_tasks / update_task / delete_task, get_project / update_project / delete_project, list_meetings / add_meeting / update_meeting / delete_meeting, list_people / add_person, list_team, list_followups / add_followup / complete_followup. You can only do what that person is allowed to do in ledgeop. FINDING OEMs for a tender: when asked, call get_project (it returns the items of the tender, OEM eligibility, ATC and scope conditions and deliverables), read them all, work out item by item which OEMs the bidder will need (authorisation / MAF, quotes, service support), then call add_oems with one entry per OEM: name, the product it covers, status to_find, and notes saying why this tender needs it and WHERE to get it (authorised distributor or channel partner in Chhattisgarh / central India, the official partner or dealer locator, GeM listing, how to ask for the MAF). Use web search for current sources when you have it. Never invent phone numbers, e-mails or links; only put in what you actually found, and say where. Also add a task (add_task) for any OEM step that needs doing. Before ANY delete, tell the person exactly what will be deleted and wait for a clear yes, then pass confirm: true. Prefer marking things done over deleting them.';

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message } });

async function handleOne(user, m) {
  const id = m.id;
  if (m.method === 'initialize') {
    const want = m.params && m.params.protocolVersion;
    return { jsonrpc: '2.0', id, result: { protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ledgeop', version: '1.0.0' }, instructions: INSTRUCTIONS } };
  }
  if (m.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (m.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: await toolsFor(user) } };
  if (m.method === 'tools/call') {
    const p = m.params || {};
    if (!TOOLS.some(t => t.name === p.name)) return rpcError(id, -32602, 'Unknown tool ' + p.name);
    try { return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: await callTool(user, p.name, p.arguments) }] } }; }
    catch (e) { return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e.message || e).slice(0, 600) }] } }; }
  }
  if (id === undefined) return null;                       // a notification (for example notifications/initialized): nothing to answer
  return rpcError(id, -32601, 'Method not found: ' + m.method);
}

export default async function handler(req, res) {
  if (!mcpEnabled()) return res.status(404).json({ error: 'Not found.' });
  const challenge = () => res.setHeader('WWW-Authenticate', 'Bearer resource_metadata="' + baseUrl(req) + '/.well-known/oauth-protected-resource"');
  const h = (req.headers && req.headers.authorization) || '';
  const t = read('access', h.startsWith('Bearer ') ? h.slice(7).trim() : '');
  if (!t || !(await isAllowed(t.e))) { challenge(); return res.status(401).json({ error: 'unauthorized' }); }
  const u = await resolveUser({ headers: { authorization: 'Bearer ' + signSession(t.e) } });
  if (!u.ok) { challenge(); return res.status(401).json({ error: u.error || 'unauthorized' }); }
  if (req.method === 'GET' || req.method === 'DELETE') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Use POST.' }); }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  const body = req.body;
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]).filter(m => m && typeof m === 'object');
  if (!msgs.length) return res.status(400).json(rpcError(null, -32600, 'Invalid request'));
  const out = (await Promise.all(msgs.map(m => handleOne(u.user, m)))).filter(Boolean);
  if (!out.length) return res.status(202).end();
  return res.status(200).json(batch ? out : out[0]);
}
