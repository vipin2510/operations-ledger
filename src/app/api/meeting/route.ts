import { NextResponse } from "next/server";

export const maxDuration = 30;

// Meeting transcript → { summary, tasks:[{title,assignee,due}] } via Claude Haiku
// with prompt caching on the stable system+tool prefix.
export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "ANTHROPIC_API_KEY is not set on the server." }, { status: 500 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const transcript = String(body.transcript || "");
  if (!transcript.trim()) return NextResponse.json({ error: 'Missing "transcript".' }, { status: 400 });
  if (transcript.length > 60000) return NextResponse.json({ error: "Transcript too long (max ~60k)." }, { status: 413 });

  const ctx = (body.context as { today?: string; people?: string[] }) || {};
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const people = Array.isArray(ctx.people) ? ctx.people.slice(0, 50) : [];

  const system = [
    {
      type: "text",
      text: `You process meeting transcripts or rough notes for an operations/sales team in Chhattisgarh, India (mixed Hindi + English is common). Call the record_meeting tool with: (1) a concise summary — 3-6 bullet-style lines of the key decisions and outcomes, plain text with newlines; and (2) the concrete action items as tasks.

For each task: a short imperative title; the owner in "assignee" if a person is named or clearly implied (match to the known people list when possible, else their name, else empty); and a due date in YYYY-MM-DD in "due" if a deadline is mentioned (resolve relative dates against today), else empty. Only extract real action items. If none, return an empty tasks array.`,
      cache_control: { type: "ephemeral" },
    },
  ];
  const tool = {
    name: "record_meeting",
    description: "Record the meeting summary and its action items.",
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string" },
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              assignee: { type: ["string", "null"] },
              due: { type: ["string", "null"] },
            },
            required: ["title"],
          },
        },
      },
      required: ["summary", "tasks"],
    },
    cache_control: { type: "ephemeral" },
  };
  const userText = `Today's date: ${today}.
Known people: ${people.length ? people.join(", ") : "(none provided)"}.
Meeting title: ${body.title || "(untitled)"}.
Agenda: ${body.agenda || "(none)"}.

Transcript / notes:
${transcript}`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-haiku-4-5",
        max_tokens: 2048,
        system,
        tools: [tool],
        tool_choice: { type: "tool", name: "record_meeting" },
        messages: [{ role: "user", content: userText }],
      }),
    });
    if (!r.ok) {
      return NextResponse.json({ error: `Anthropic HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}` }, { status: 502 });
    }
    const data = await r.json();
    const block = Array.isArray(data.content) && data.content.find((b: { type: string }) => b.type === "tool_use");
    if (!block) return NextResponse.json({ error: "No structured output returned." }, { status: 502 });
    const out = block.input || {};
    return NextResponse.json({
      summary: String(out.summary || ""),
      tasks: Array.isArray(out.tasks) ? out.tasks.filter((t: { title?: string }) => t && t.title) : [],
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
