"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Mic, Square, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLedger } from "./ledger-context";
import { saveProject, setStage, setProjectStatus } from "@/app/actions";
import { todayISO } from "@/lib/helpers";
import type { Project, StageStatus } from "@/lib/types";

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>; resultIndex: number }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

export function VoiceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { ledger, run, goTo } = useLedger();
  const [lang, setLang] = useState("hi-IN");
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const baseRef = useRef("");

  function getRecognition(): SpeechRecognitionLike | null {
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    return Ctor ? new Ctor() : null;
  }

  function start() {
    const rec = getRecognition();
    if (!rec) {
      toast.warning("This browser doesn’t support speech recognition. Type your command instead. (Chrome recommended.)");
      return;
    }
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    baseRef.current = text ? text + " " : "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        interim += e.results[i][0].transcript;
      }
      setText(baseRef.current + interim);
    };
    rec.onerror = (e) => { toast.error("Mic error: " + e.error); setListening(false); };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  }

  function stop() {
    recRef.current?.stop();
    setListening(false);
  }

  async function runAssistant() {
    const t = text.trim();
    if (!t) {
      toast.warning("Say or type a command first.");
      return;
    }
    stop();
    setBusy(true);
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "command_text",
          text: t,
          context: { today: todayISO(), projects: ledger.projects.map((p) => ({ name: p.name, pipeline: p.pipeline })) },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Service error (${res.status}).`);
      await applyAction(data.action);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function applyAction(action: Record<string, unknown>) {
    const a = action || {};
    const type = a.action as string;
    const find = (nm: string) =>
      ledger.projects.find((p) => p.name.toLowerCase() === String(nm || "").toLowerCase()) ||
      ledger.projects.find((p) => p.name.toLowerCase().includes(String(nm || "").toLowerCase()));

    if (type === "add_project") {
      const pipeline = ["ai", "gem", "training"].includes(a.pipeline as string) ? (a.pipeline as string) : (ledger.pipelines[0]?.key ?? "ai");
      const value = Number(a.value) || 0;
      const proj: Project = {
        id: "", pipeline, name: String(a.name || "New project"), client: String(a.client || ""),
        contact: String(a.contact || ""), status: "pipeline", assignee: String(a.assignee || ""),
        notes: String(a.notes || ""), createdAt: "", updatedAt: "",
        firms: a.firm || value ? [{ id: "", firm: String(a.firm || ""), value }] : [],
        steps: a.nextStep ? [{ id: "", text: String(a.nextStep), assignee: String(a.assignee || ""), due: String(a.nextDue || ""), done: false, doneAt: null }] : [],
        stages: {}, value, nextStep: "", nextDue: "",
      };
      run(() => saveProject(proj), `Added project “${proj.name}”.`);
      goTo(pipeline);
    } else if (type === "update_stage") {
      const p = find(String(a.targetProject || ""));
      if (!p) { toast.warning(`Couldn’t find project “${a.targetProject}”.`); return; }
      const status = a.status as string;
      if (status === "pending") run(() => setStage(p.id, String(a.stage), null), "Stage cleared.");
      else run(() => setStage(p.id, String(a.stage), (status === "done" ? "done" : "in_progress") as StageStatus), "Stage updated.");
      goTo(p.pipeline);
    } else if (type === "set_next_step") {
      const p = find(String(a.targetProject || ""));
      if (!p) { toast.warning(`Couldn’t find project “${a.targetProject}”.`); return; }
      const steps = [...p.steps];
      const foIdx = steps.findIndex((s) => !s.done);
      if (a.nextStep && foIdx >= 0) steps[foIdx] = { ...steps[foIdx], text: String(a.nextStep), due: String(a.nextDue || steps[foIdx].due) };
      else if (a.nextStep) steps.push({ id: "", text: String(a.nextStep), assignee: String(a.assignee || p.assignee), due: String(a.nextDue || ""), done: false, doneAt: null });
      run(() => saveProject({ ...p, assignee: a.assignee ? String(a.assignee) : p.assignee, steps }), "Updated.");
      goTo(p.pipeline);
    } else {
      toast.info(String(a.summary || "Nothing to do."));
      return;
    }
    onClose();
    setText("");
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { stop(); onClose(); } }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="eyebrow">Voice assistant</div>
          <DialogTitle>Speak a command</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          e.g. “Add a GeM tender for Forest Department, printing from Bhagyalakshmi, five lakh” · “Mark proposal done for SECR Raipur” · “Next step for Trade Fair is get printing quote by Friday”. Uses your browser’s speech recognition (Chrome recommended).
        </p>
        <div className="flex items-center gap-2">
          <Select value={lang} onValueChange={(v) => v && setLang(v)}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="hi-IN">Hindi</SelectItem>
              <SelectItem value="en-IN">English (India)</SelectItem>
            </SelectContent>
          </Select>
          {listening ? (
            <Button variant="destructive" className="gap-1.5" onClick={stop}><Square className="size-4" /> Stop</Button>
          ) : (
            <Button variant="outline" className="gap-1.5" onClick={start}><Mic className="size-4" /> Listen</Button>
          )}
          {listening && <span className="text-xs text-copper animate-pulse">● listening…</span>}
        </div>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-28" placeholder="Transcript appears here — or just type your command…" />
        <DialogFooter>
          <Button variant="ghost" onClick={() => { stop(); onClose(); }} disabled={busy}>Cancel</Button>
          <Button onClick={runAssistant} disabled={busy} className="gap-1.5">
            <Sparkles className="size-4" /> {busy ? "Working…" : "Run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
