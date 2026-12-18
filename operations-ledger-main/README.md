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
  command parsing (`/api/voice`); live transcription bridge (`/api/realtime`).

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
vercel dev
```

## Configuration

No secrets live in this repo. The serverless functions read everything from
environment variables (set them in Vercel or a local `.env`):

| Var | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Document store (`public.ops_ledger`) |
| `ANTHROPIC_API_KEY` | Meeting + voice-command AI |
| `OPENAI_API_KEY` | Whisper STT + notes/command parsing |
| `SARVAM_API_KEY` | Live transcription bridge |
| `GOOGLE_CLIENT_ID`, `ALLOWED_EMAILS` | Login gate (optional; off if unset) |
| `GOOGLE_SERVICE_ACCOUNT`, `GOOGLE_CALENDAR_ID` | Calendar sync (optional) |

Run `supabase_setup.sql` once in the Supabase SQL editor to create the table.

Built-in self-tests: open the app with `?test=1` or run `opsLedger.test()` in the console.
