import { NextResponse } from "next/server";

// Forward a task assignment to an external webhook (TASK_WEBHOOK_URL). No-op if unset.
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const url = process.env.TASK_WEBHOOK_URL;
  if (!url) return NextResponse.json({ ok: true, forwarded: false });
  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (process.env.TASK_WEBHOOK_AUTH) headers.Authorization = process.env.TASK_WEBHOOK_AUTH;
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ type: "task_assigned", task: body, at: new Date().toISOString() }),
    });
    return NextResponse.json({ ok: r.ok, forwarded: true, status: r.status });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}
