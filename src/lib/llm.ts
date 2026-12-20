import "server-only";

// Shared LLM + STT helpers (ported from the legacy /api/voice).
// STT: Whisper (OpenAI default, Groq optional). Structured parsing: OpenAI
// chat (default) or Claude (LLM_PROVIDER=anthropic).

export interface Tool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const PIPELINES: Record<string, { label: string; stages: string[] }> = {
  ai: { label: "AI Solutions", stages: ["lead", "meeting", "proposal", "followup", "approved", "delivered", "paid"] },
  gem: { label: "GeM Tenders", stages: ["tender", "docs", "submitted", "wo", "supply", "paid", "reconciled", "suppliers_paid"] },
  training: { label: "Training Dept", stages: ["lead", "scoping", "proposal", "confirmed", "setup", "delivered", "certified", "paid"] },
};

export async function transcribe(buffer: Buffer, mimeType: string): Promise<string> {
  const provider = (process.env.STT_PROVIDER || "openai").toLowerCase();
  const isGroq = provider === "groq";
  const key = isGroq ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY;
  if (!key) throw new Error(`${isGroq ? "GROQ_API_KEY" : "OPENAI_API_KEY"} is not set on the server.`);
  const url = isGroq
    ? "https://api.groq.com/openai/v1/audio/transcriptions"
    : "https://api.openai.com/v1/audio/transcriptions";
  const model = isGroq ? "whisper-large-v3-turbo" : "whisper-1";
  const ext = (mimeType.split("/")[1] || "webm").split(";")[0];
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), `audio.${ext}`);
  form.append("model", model);
  const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) throw new Error(`STT HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  const data = await r.json();
  return data.text || "";
}

export interface LedgerContext {
  today?: string;
  projects?: { name: string; pipeline: string }[];
}

export async function interpret(transcript: string, context: LedgerContext): Promise<Record<string, unknown>> {
  const today = context.today || new Date().toISOString().slice(0, 10);
  const projects = Array.isArray(context.projects) ? context.projects.slice(0, 200) : [];
  const projectList = projects.map((p) => `- "${p.name}" (${p.pipeline})`).join("\n") || "(none yet)";
  const stageHelp = Object.entries(PIPELINES).map(([k, v]) => `${k} (${v.label}): ${v.stages.join(", ")}`).join("\n");

  const system = `You convert a spoken instruction about a sales/operations ledger into ONE structured action by calling the ledger_action tool.

Today's date is ${today}. Resolve relative dates ("next week", "Friday", "in 3 days") to an absolute YYYY-MM-DD.

Pipelines and their stage ids:
${stageHelp}

Existing projects (match the spoken name to the closest one; copy its exact name into targetProject):
${projectList}

Rules:
- "add / create / new project/tender/training" → action "add_project". Infer pipeline: tenders/GeM → gem; training/workshop/course → training; otherwise ai. Extract name, client, firm, value (a plain number in rupees — "5 lakh" = 500000, "2 cr" = 20000000), contact, assignee, nextStep, nextDue, notes when present.
- "mark/set <stage> as done/in progress/pending for <project>" → action "update_stage". Put the stage id in "stage", status in "status", and the matched existing project name in "targetProject".
- "assign <project> to <person>" / "next step for <project> is ..." / "follow up ... by <date>" → action "set_next_step" with targetProject + assignee/nextStep/nextDue.
- If the instruction is unclear or not a ledger command → action "none".
- Always fill "summary" with a short human-readable description of what you are doing.
- Use null for any field you cannot determine.`;

  const tool: Tool = {
    name: "ledger_action",
    description: "Record the single structured action that matches the spoken instruction.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add_project", "update_stage", "set_next_step", "none"] },
        pipeline: { type: ["string", "null"], enum: ["ai", "gem", "training", null] },
        name: { type: ["string", "null"] },
        client: { type: ["string", "null"] },
        firm: { type: ["string", "null"] },
        value: { type: ["number", "null"] },
        contact: { type: ["string", "null"] },
        assignee: { type: ["string", "null"] },
        nextStep: { type: ["string", "null"] },
        nextDue: { type: ["string", "null"] },
        notes: { type: ["string", "null"] },
        targetProject: { type: ["string", "null"] },
        stage: { type: ["string", "null"] },
        status: { type: ["string", "null"], enum: ["pending", "in_progress", "done", null] },
        summary: { type: "string" },
      },
      required: ["action", "summary"],
    },
  };
  return callLLM(system, transcript, tool);
}

export async function extractProjects(
  notes: string, defaultPipeline: string | undefined, context: LedgerContext,
): Promise<Record<string, unknown>[]> {
  const def = ["ai", "gem", "training"].includes(defaultPipeline || "") ? defaultPipeline! : "ai";
  const today = context.today || new Date().toISOString().slice(0, 10);
  const system = `You read freeform notes (dictated voice notes, meeting notes, or brainstormed lists — possibly mixing Hindi and English) and extract the distinct projects / opportunities / deals mentioned, returning them via the extract_projects tool.

Today's date is ${today}. Resolve any relative dates to YYYY-MM-DD.

Guidance:
- One entry per distinct project/idea/opportunity. Don't merge unrelated items; don't invent items.
- Keep "name" short and specific.
- If the notes group items under a department/ministry/client, put that in "client".
- Extract value (plain rupee number — "5 lakh" = 500000, "2 cr" = 20000000), contact, assignee, nextStep, nextDue when mentioned; otherwise null.
- pipeline: "gem" for GeM tenders/procurement, "training" for training/workshops/courses, otherwise "${def}".
- Put extra context into "notes".`;
  const tool: Tool = {
    name: "extract_projects",
    description: "Return the list of distinct projects found in the notes.",
    input_schema: {
      type: "object",
      properties: {
        projects: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              client: { type: ["string", "null"] },
              firm: { type: ["string", "null"] },
              value: { type: ["number", "null"] },
              contact: { type: ["string", "null"] },
              assignee: { type: ["string", "null"] },
              nextStep: { type: ["string", "null"] },
              nextDue: { type: ["string", "null"] },
              notes: { type: ["string", "null"] },
              pipeline: { type: ["string", "null"], enum: ["ai", "gem", "training", null] },
            },
            required: ["name"],
          },
        },
      },
      required: ["projects"],
    },
  };
  const out = await callLLM(system, notes, tool);
  if (!out || !Array.isArray(out.projects)) throw new Error("No projects extracted.");
  return out.projects as Record<string, unknown>[];
}

export async function callLLM(system: string, userText: string, tool: Tool): Promise<Record<string, unknown>> {
  const provider = (process.env.LLM_PROVIDER || "openai").toLowerCase();
  return provider === "anthropic"
    ? callClaude(system, userText, tool)
    : callOpenAIChat(system, userText, tool);
}

async function callOpenAIChat(system: string, userText: string, tool: Tool): Promise<Record<string, unknown>> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set on the server.");
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.OPENAI_LLM_MODEL || "gpt-4o-mini",
      temperature: 0,
      messages: [{ role: "system", content: system }, { role: "user", content: userText }],
      tools: [{ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }],
      tool_choice: { type: "function", function: { name: tool.name } },
    }),
  });
  if (!r.ok) throw new Error(`OpenAI HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  const data = await r.json();
  const call = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!call) throw new Error("No structured output returned.");
  try {
    return JSON.parse(call.function.arguments);
  } catch {
    throw new Error("Could not parse structured output.");
  }
}

async function callClaude(system: string, userText: string, tool: Tool): Promise<Record<string, unknown>> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set on the server.");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_LLM_MODEL || "claude-opus-4-8",
      max_tokens: 4096,
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: tool.name },
      messages: [{ role: "user", content: userText }],
    }),
  });
  if (!r.ok) throw new Error(`Anthropic HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  const data = await r.json();
  const block = Array.isArray(data.content) && data.content.find((b: { type: string }) => b.type === "tool_use");
  if (!block) throw new Error("No structured output returned.");
  return block.input as Record<string, unknown>;
}
