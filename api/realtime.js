// wss://<host>/api/realtime — live-caption bridge to Sarvam Saaras v4 Realtime.
// Runs as a Vercel Fluid-compute WebSocket function. The browser cannot set Sarvam's
// auth header and the key must never reach the page, so this function holds
// SARVAM_API_KEY and relays JSON messages both ways. Ported from the Sarvam test bridge.
//
// Client → bridge: {event:'audio_input', audio:<base64 16kHz linear16 PCM>}, {event:'end'}, {event:'ping'}
// bridge → client: {event:'proxy.ready'}, Sarvam {event:'transcript.partial'|'transcript.final', text}, errors.
//
// Env: SARVAM_API_KEY (server-side only). Vercel closes the socket at maxDuration (300s);
// the client rotates to a fresh connection before then.
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');

const SARVAM_WS = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';
const LANG_RE = /^(auto|[a-z]{2,3}-IN)$/;
const MAX_PENDING = 100;

const server = http.createServer((req, res) => {
  res.statusCode = 426;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: 'This endpoint only accepts WebSocket connections.' }));
});
const wss = new WebSocketServer({ server, maxPayload: 512 * 1024 });
const log = (id, ...a) => console.log(`[realtime ${id}]`, ...a);

wss.on('connection', (client, req) => {
  const id = Math.random().toString(36).slice(2, 8);
  const sendClient = obj => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(obj)); };
  const failClient = (code, message) => { sendClient({ event: 'proxy.error', code, message, fatal: true }); client.close(4000, code.slice(0, 100)); };

  const key = process.env.SARVAM_API_KEY;
  if (!key) return failClient('missing_key', 'Server is missing the SARVAM_API_KEY environment variable.');

  const url = new URL(req.url, 'http://localhost');
  const language = url.searchParams.get('language_code') || 'auto';
  if (!LANG_RE.test(language)) return failClient('invalid_language', 'Invalid language_code.');

  const params = new URLSearchParams({
    language_code: language, model: 'saaras:v4', stream_type: 'balanced', mode: 'codemix',
    endpointing: 'vad', encoding: 'linear16', sample_rate: '16000',
  });
  const started = Date.now();
  let pending = [], audioMsgs = 0, finals = 0;
  const upstream = new WebSocket(`${SARVAM_WS}?${params}`, { headers: { 'api-subscription-key': key }, handshakeTimeout: 10000 });
  log(id, `client connected, lang=${language}`);

  upstream.on('open', () => { for (const m of pending) upstream.send(m); pending = []; sendClient({ event: 'proxy.ready' }); });
  upstream.on('unexpected-response', (_req, res) => {
    let body = '';
    res.on('data', c => { if (body.length < 500) body += c; });
    res.on('end', () => {
      const hint = res.statusCode === 401 || res.statusCode === 403 ? ' (check SARVAM_API_KEY / realtime access)' :
                   res.statusCode === 429 ? ' (rate limit / quota exceeded)' : '';
      failClient('sarvam_handshake', `Sarvam rejected the realtime connection: HTTP ${res.statusCode}${hint}. ${body.slice(0, 200)}`.trim());
    });
  });
  upstream.on('message', data => {
    const text = data.toString();
    try { const m = JSON.parse(text); if (m.event === 'transcript.final') finals++; } catch {}
    if (client.readyState === WebSocket.OPEN) client.send(text);
    if (text.includes('"session.end"')) setTimeout(() => { if (upstream.readyState === WebSocket.OPEN) upstream.close(1000); }, 200);
  });
  upstream.on('error', err => sendClient({ event: 'proxy.error', code: 'sarvam_connection', message: `Sarvam connection error: ${err.message}` }));
  upstream.on('close', (code, reason) => {
    log(id, `sarvam closed ${code} after ${((Date.now() - started) / 1000).toFixed(1)}s, audio=${audioMsgs}, finals=${finals}`);
    sendClient({ event: 'proxy.upstream_closed', code, reason: reason.toString() });
    if (client.readyState === WebSocket.OPEN) client.close(1000, 'Sarvam connection closed');
  });

  client.on('message', data => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return sendClient({ event: 'proxy.error', code: 'bad_message', message: 'Invalid message from browser' }); }
    if (!['audio_input', 'end', 'flush', 'ping', 'speech_start', 'speech_end'].includes(msg.event)) return;
    if (msg.event === 'audio_input') audioMsgs++;
    const out = msg.event === 'audio_input' ? JSON.stringify({ event: 'audio_input', audio: String(msg.audio || '') }) : JSON.stringify({ event: msg.event });
    if (upstream.readyState === WebSocket.OPEN) upstream.send(out);
    else if (upstream.readyState === WebSocket.CONNECTING && pending.length < MAX_PENDING) pending.push(out);
  });
  client.on('close', () => {
    if (upstream.readyState === WebSocket.OPEN) { try { upstream.send(JSON.stringify({ event: 'end' })); } catch {} setTimeout(() => { if (upstream.readyState === WebSocket.OPEN) upstream.close(); }, 1500); }
    else if (upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
  });
  client.on('error', () => {});
});

module.exports = server;
