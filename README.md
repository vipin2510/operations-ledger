# Operations Ledger

A single matrix for every deal — lead to last rupee. A lightweight PM/CRM for an
operations & sales team: a stage matrix across custom pipelines, financial targets
per head, standalone todos, meetings with AI action-item extraction, people
profiles with one-tap WhatsApp, and live voice capture.

**Live:** https://operations-ledger-two.vercel.app

## Stack

- **Frontend (`client/`):** React 18 + Vite. Plain CSS (`src/styles.css`), no UI framework.
- **Backend (`server/`):** Express. One handler per route in `server/routes/`; Supabase jsonb
  row as the document store (server-side, service-role key only).
- **AI:** meeting transcript → summary + tasks (Claude Haiku); voice dictation & command
  parsing (`/api/voice`); browser-native live speech recognition.

## Features

- **Pipelines & stage matrix** — custom sections, per-stage status, idle/missed-step health.
- **Targets** — per-head target vs achieved (sanctioned + completed) and received.
- **Projects** — multiple firms per project (value = sum), a steps checklist (assign,
  complete, WhatsApp the owner), notes, and move-between-sections.
- **Todos** — stand-alone non-project tasks, priorities, drag-to-reorder, delay reasons.
- **Meetings** — agenda, attendees, location, AI processing, mark-completed + follow-ups.
- **People** — profiles (name, WhatsApp number, role) reused everywhere work is assigned.
- **Google** — optional sign-in gate + shared-calendar sync (service account).

## Running locally

```bash
npm install
cp .env.example .env     # fill in the keys you need
npm run dev              # API on :3001, React dev server on :5173 (proxies /api)
```

Production-style: `npm run build && npm start` serves the built client and the API from
one Express process on `PORT` (default 3001).

Tests: `npm test` (model/normalizer unit tests + render smoke tests for every screen).

## Configuration

No secrets live in this repo. The serverless functions read everything from
environment variables (a `.env` file in the repo root, or your host's environment settings):

| Var | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Document store (`public.ops_ledger`) |
| `ANTHROPIC_API_KEY` | Meeting summaries; optional voice-command AI with `LLM_PROVIDER=anthropic` |
| `OPENAI_API_KEY` | Default voice-command/notes AI and Whisper STT |
| `LLM_PROVIDER=anthropic` or `gemini` | Use Anthropic or Google Gemini instead of OpenAI for the chatbot, voice-command and notes AI |
| `GEMINI_API_KEY`, `GEMINI_LLM_MODEL` | Key for `LLM_PROVIDER=gemini` (model defaults to `gemini-2.5-flash`) |
| `GROQ_API_KEY`, `STT_PROVIDER=groq` | Optional Whisper-compatible STT provider instead of OpenAI |
| `GOOGLE_CLIENT_ID` | Google login (optional; login is off if unset). Who may sign in is the users list in the database — seed the first admin with `db/0004_seed_admin.sql`, then manage users in Team & Roles |
| `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL` | One-click **Connect Google Calendar** per user (Connectors page). Needs the redirect URI `<PUBLIC_URL>/api/connectors/google/callback` added to the OAuth client, and the Google Calendar API enabled |
| `GOOGLE_SERVICE_ACCOUNT`, `GOOGLE_CALENDAR_ID` | Calendar sync (optional fallback: a shared calendar, or a Calendar ID per person shared with a service account) |

Browser speech recognition does not need an API key. The command assistant and
Whisper fallback do need their respective server-side API configuration.
Without Supabase environment variables, the app can still run locally, but cloud
ledger loading/saving will report that the database is not configured.

Run `supabase_setup.sql` once in the Supabase SQL editor to create the table.

## Voice recognition

The voice assistant and live dictation use the browser's Web Speech API
(`SpeechRecognition` or `webkitSpeechRecognition`) when supported. The language
selector offers Hindi (`hi-IN`) and English (India, `en-IN`). Recognition support
and quality vary by browser; Chrome is the recommended option. Use the site over
HTTPS (or localhost) and grant microphone permission.

Web Speech API recognition may rely on a remote browser-managed recognition
service; it is not guaranteed to work offline or to process audio only on-device.
If browser recognition is unavailable or not working, the voice modal offers an
explicit Whisper fallback. It records only after you select that fallback and
uploads the recording to the configured `/api/voice` transcription provider
(OpenAI by default, or Groq when configured) when you stop the recording. The
separate field dictation microphones also continue to use `/api/voice`.
