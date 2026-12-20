# Operations Ledger

A single matrix for every deal — lead to last rupee. A lightweight PM/CRM for an
operations & sales team: a stage matrix across custom pipelines, financial targets
per head, standalone todos, meetings with AI action-item extraction, people
profiles with one-tap WhatsApp, and live voice capture.

**Live:** https://operations-ledger-two.vercel.app

## Stack

- **Frontend:** one self-contained `index.html` — vanilla HTML/CSS/JS, no build step.
- **Backend:** Vercel serverless functions in `api/` (Node) + one Supabase jsonb row
  as the document store (accessed server-side only, via the service-role key).
- **AI:** meeting transcript → summary + tasks (Claude Haiku); voice dictation &
  command parsing (`/api/voice`); browser-native live speech recognition.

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

Install the Vercel CLI once if it is not already installed:

```bash
npm install -g vercel
```

Then run the app from this project directory (the `--local` option avoids
linking it to a Vercel project):

```bash
vercel dev --local
```

This serves both the frontend and the `api/` functions. A static server such as
`python -m http.server` only serves files; it cannot handle `/api/*` requests
(GET requests return 404 and POST requests return 501). If the project is linked
to Vercel, use `vercel env pull .env.local` to fetch its development environment.
Otherwise, create `.env.local` with the variables needed by the APIs you want to
test. Local environment files are ignored by Git.

On Windows, if Vercel reports `EPERM` while creating symlinks in its builder
cache, enable Developer Mode in Windows Settings or run the terminal with
administrator privileges, then retry.

## Configuration

No secrets live in this repo. The serverless functions read everything from
environment variables (set them in Vercel or a local `.env.local`):

| Var | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Document store (`public.ops_ledger`) |
| `ANTHROPIC_API_KEY` | Meeting summaries; optional voice-command AI with `LLM_PROVIDER=anthropic` |
| `OPENAI_API_KEY` | Default voice-command/notes AI and Whisper STT |
| `LLM_PROVIDER=anthropic` | Use Anthropic instead of OpenAI for voice-command/notes AI |
| `GROQ_API_KEY`, `STT_PROVIDER=groq` | Optional Whisper-compatible STT provider instead of OpenAI |
| `GOOGLE_CLIENT_ID`, `ALLOWED_EMAILS` | Login gate (optional; off if unset) |
| `GOOGLE_SERVICE_ACCOUNT`, `GOOGLE_CALENDAR_ID` | Calendar sync (optional) |

Browser speech recognition does not need an API key. The command assistant and
Whisper fallback do need their respective server-side API configuration.
Without Supabase environment variables, the app can still run locally, but cloud
ledger loading/saving will report that the database is not configured.

Run `supabase_setup.sql` once in the Supabase SQL editor to create the table.

Built-in self-tests: open the app with `?test=1` or run `opsLedger.test()` in the console.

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
