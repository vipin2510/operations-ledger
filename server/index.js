// Operations Ledger — Express server.
// Serves the /api/* routes and (in production) the built React app from client/dist.
import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

import ledger from './routes/ledger.js';
import meeting from './routes/meeting.js';
import voice from './routes/voice.js';
import chat from './routes/chat.js';
import access from './routes/access.js';
import settings from './routes/settings.js';
import prefs from './routes/prefs.js';
import report from './routes/report.js';
import calendar from './routes/calendar.js';
import connectors, { googleCallback } from './routes/connectors.js';
import session from './routes/session.js';
import { legalRoute } from './legal.js';
import { landingRoute } from './landing.js';
import notify from './routes/notify.js';
import tender from './routes/tender.js';
import approvalDocs from './routes/approvalDocs.js';
import authConfig from './routes/auth-config.js';
import mcp from './routes/mcp.js';
import claudeAccess from './routes/claudeAccess.js';
import tenderInbox from './routes/tenderInbox.js';
import { mcpEnabled, resourceMetadata, serverMetadata, register, authorizePage, confirm, token } from './mcp/oauth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from the repo root, then server/ (dotenv never overrides values already set).
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '.env') });
const app = express();
app.disable('x-powered-by');

// Voice uploads arrive as base64 JSON (up to ~24 MB of audio).
app.use(express.json({ limit: '40mb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Route handlers are plain (req, res) functions; wrap so a thrown error becomes a 500.
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
app.all('/api/auth-config', wrap(authConfig));
app.all('/api/ledger', wrap(ledger));
app.all('/api/meeting', wrap(meeting));
app.all('/api/voice', wrap(voice));
app.all('/api/chat', wrap(chat));
app.all('/api/access', wrap(access));
app.all('/api/settings', wrap(settings));
app.all('/api/prefs', wrap(prefs));
app.all('/api/report', wrap(report));
app.all('/api/calendar', wrap(calendar));
app.all('/api/session', wrap(session));
app.get('/api/connectors/google/callback', wrap(googleCallback));
app.all('/api/connectors', wrap(connectors));
app.all('/api/notify', wrap(notify));
app.all('/api/tender', wrap(tender));
app.all('/api/approval-docs', wrap(approvalDocs));
app.all('/api/claude-access', wrap(claudeAccess));
app.all('/api/tender-inbox', wrap(tenderInbox));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Claude connector (MCP) — only accounts an admin has allowed (Connectors page) can ever sign in.
const mcpOnly = fn => (req, res, next) => (mcpEnabled() ? Promise.resolve(fn(req, res)).catch(next) : res.status(404).json({ error: 'Not found.' }));
app.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], mcpOnly(resourceMetadata));
app.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp'], mcpOnly(serverMetadata));
app.post('/oauth/register', mcpOnly(register));
app.get('/oauth/authorize', mcpOnly(authorizePage));
app.post('/oauth/confirm', mcpOnly(confirm));
app.post('/oauth/token', mcpOnly(token));
app.all('/mcp', wrap(mcp));

// Public home page and legal pages (no sign-in needed). The app itself lives at /dashboard, /board, …
app.get('/', landingRoute);
app.get('/privacy', legalRoute('privacy'));
app.get('/terms', legalRoute('terms'));

// Production: serve the built client.
const dist = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1y', setHeaders: (res, p) => {
    if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const bad0 = err && (err.type === 'entity.parse.failed' || err.status === 400);
  if (!bad0) console.error(err);
  if (res.headersSent) return;
  const bad = err && (err.type === 'entity.parse.failed' || err.status === 400);
  const big = err && err.type === 'entity.too.large';
  res.status(big ? 413 : bad ? 400 : 500).json({ error: big ? 'Request too large.' : bad ? 'Invalid JSON.' : 'Server error.' });
});

export default app;

const port = Number(process.env.PORT) || 3001;
if (!process.env.VERCEL && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // HOST=127.0.0.1 keeps it behind a reverse proxy; unset = all interfaces (local dev).
  const onListen = () => console.log(`Operations Ledger API on http://${process.env.HOST || 'localhost'}:${port}`);
  if (process.env.HOST) app.listen(port, process.env.HOST, onListen); else app.listen(port, onListen);
}
