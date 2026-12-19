"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLedger } from "../ledger-context";
import { saveMeeting, saveTask } from "@/app/actions";
import { todayISO } from "@/lib/helpers";
import type { Meeting, Task } from "@/lib/types";

export function MeetingModal({ state, onClose }: { state: { open: boolean; editId?: string }; onClose: () => void }) {
  const { ledger, peopleNames, run } = useLedger();
  const m = state.editId ? ledger.meetings.find((x) => x.id === state.editId) : null;
  const [title, setTitle] = useState(m?.title ?? "");
  const [datetime, setDatetime] = useState(m?.datetime ?? "");
  const [location, setLocation] = useState(m?.location ?? "");
  const [attendees, setAttendees] = useState((m?.attendees ?? []).join(", "));
  const [agenda, setAgenda] = useState(m?.agenda ?? "");

  function submit() {
    const ttl = title.trim();
    if (!ttl) {
      toast.warning("Meeting needs a title.");
      return;
    }
    const meeting: Meeting = {
      id: m?.id ?? "",
      title: ttl,
      datetime,
      location: location.trim(),
      attendees: attendees.split(",").map((s) => s.trim()).filter(Boolean),
      agenda: agenda.trim(),
      transcript: m?.transcript ?? "",
      summary: m?.summary ?? "",
      done: m?.done ?? false,
      completedAt: m?.completedAt ?? null,
      processedAt: m?.processedAt ?? null,
      createdAt: m?.createdAt ?? "",
      taskIds: m?.taskIds ?? [],
    };
    run(() => saveMeeting(meeting), m ? "Meeting saved." : "Meeting added.");
    onClose();
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="eyebrow">{m ? "Edit meeting" : "New meeting"}</div>
          <DialogTitle>{m ? "Edit Meeting" : "Add Meeting"}</DialogTitle>
        </DialogHeader>
        <datalist id="people-list-mtg">{peopleNames.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="mt_title">Title *</Label>
            <Input id="mt_title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Forest Dept — AI demo review" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="mt_dt">Date &amp; time</Label>
              <Input id="mt_dt" type="datetime-local" className="font-mono" value={datetime} onChange={(e) => setDatetime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mt_loc">Location</Label>
              <Input id="mt_loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Forest HQ / Google Meet" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mt_att">Attendees <span className="text-muted-foreground font-normal">(comma-separated)</span></Label>
            <Input id="mt_att" list="people-list-mtg" value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="e.g. Vipin ji, DRM sir" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mt_agenda">Agenda</Label>
            <Textarea id="mt_agenda" value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder="Points to cover…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{m ? "Save" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MeetingProcessModal({ state, onClose }: { state: { open: boolean; id?: string }; onClose: () => void }) {
  const { ledger } = useLedger();
  const m = state.id ? ledger.meetings.find((x) => x.id === state.id) : null;
  const [text, setText] = useState(m?.transcript ?? "");
  const [busy, setBusy] = useState(false);

  async function process() {
    if (!m) return;
    const t = text.trim();
    if (!t) {
      toast.warning("Paste the transcript first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/meeting", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: m.title, agenda: m.agenda, transcript: t,
          context: { today: todayISO(), people: ledger.people.map((p) => p.name) },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Service error (${res.status}).`);
      await saveMeeting({ ...m, transcript: t, summary: String(data.summary || ""), processedAt: new Date().toISOString() });
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      for (const tk of tasks) {
        const task: Task = {
          id: "", title: String(tk.title || ""), assignees: tk.assignee ? [tk.assignee] : [],
          priority: "normal", order: 0, due: tk.due || "", status: "open",
          projectId: null, pipeline: null, meetingId: m.id, source: "meeting",
          delayReason: null, notifiedAt: null, completedAt: null, createdAt: "",
        };
        if (task.title) await saveTask(task);
      }
      toast.success(`Summarised + created ${tasks.length} task${tasks.length === 1 ? "" : "s"}.`);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="eyebrow">Process with AI</div>
          <DialogTitle>{m?.title ?? "Meeting"}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Paste the transcript or rough notes. Claude (Haiku) writes a short summary and pulls out action items as tasks.
        </p>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-40" placeholder="Transcript / notes…" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={process} disabled={busy} className="gap-1.5">
            <Sparkles className="size-4" /> {busy ? "Processing…" : "Process"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
