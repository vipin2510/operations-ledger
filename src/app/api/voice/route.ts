import { NextResponse } from "next/server";
import { transcribe, interpret, extractProjects, type LedgerContext } from "@/lib/llm";

export const maxDuration = 30;

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const mode = (body.mode as string) || "transcribe";
  const context = (body.context as LedgerContext) || {};

  if (mode === "notes") {
    const notes = String(body.text || "");
    if (!notes.trim()) return NextResponse.json({ error: 'Missing "text".' }, { status: 400 });
    if (notes.length > 20000) return NextResponse.json({ error: "Notes too long (max ~20k)." }, { status: 413 });
    try {
      return NextResponse.json({ projects: await extractProjects(notes, body.pipeline as string, context) });
    } catch (e) {
      return NextResponse.json({ error: "Notes extraction failed: " + (e as Error).message }, { status: 502 });
    }
  }

  if (mode === "command_text") {
    const text = String(body.text || "");
    if (!text.trim()) return NextResponse.json({ error: 'Missing "text".' }, { status: 400 });
    try {
      return NextResponse.json({ text, action: await interpret(text, context) });
    } catch (e) {
      return NextResponse.json({ error: "Command understanding failed: " + (e as Error).message, text }, { status: 502 });
    }
  }

  const audio = body.audio as string;
  const mimeType = (body.mimeType as string) || "audio/webm";
  if (!audio || typeof audio !== "string") {
    return NextResponse.json({ error: 'Missing "audio" (base64).' }, { status: 400 });
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(audio, "base64");
  } catch {
    return NextResponse.json({ error: "Could not decode audio." }, { status: 400 });
  }
  if (!buf.length) return NextResponse.json({ error: "Empty audio." }, { status: 400 });
  if (buf.length > 24 * 1024 * 1024) return NextResponse.json({ error: "Audio too large (max ~24MB)." }, { status: 413 });

  let text: string;
  try {
    text = (await transcribe(buf, mimeType)).trim();
  } catch (e) {
    return NextResponse.json({ error: "Transcription failed: " + (e as Error).message }, { status: 502 });
  }

  if (mode === "transcribe") return NextResponse.json({ text });
  if (mode === "command") {
    if (!text) return NextResponse.json({ text, action: { action: "none", summary: "No speech detected." } });
    try {
      return NextResponse.json({ text, action: await interpret(text, context) });
    } catch (e) {
      return NextResponse.json({ error: "Command understanding failed: " + (e as Error).message, text }, { status: 502 });
    }
  }
  return NextResponse.json({ error: "Unknown mode: " + mode }, { status: 400 });
}
