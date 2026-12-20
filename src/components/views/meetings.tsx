"use client";

import { toast } from "sonner";
import { Plus, Pencil, Trash2, Sparkles, CalendarPlus, CheckCircle2, RotateCcw, CalendarDays } from "lucide-react";
import { useLedger } from "../ledger-context";
import { saveMeeting, deleteMeeting } from "@/app/actions";
import { todayISO } from "@/lib/helpers";
import type { Meeting } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

async function calendarAdd(events: Record<string, unknown>[]) {
  try {
    const r = await fetch("/api/calendar", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Calendar error.");
    toast.success(`Added ${d.created} event${d.created === 1 ? "" : "s"} to Google Calendar.`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

function fmtDT(s: string) {
  if (!s) return "No time set";
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function MeetingsView() {
  const { ledger, openMeeting, openMeetingProcess, openTask, run } = useLedger();
  const ms = [...ledger.meetings].sort((a, b) => (b.datetime || b.createdAt).localeCompare(a.datetime || a.createdAt));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="eyebrow">Conversations</div>
          <h2 className="text-xl font-semibold tracking-tight">Meetings</h2>
        </div>
        <Button onClick={() => openMeeting()} className="gap-1.5"><Plus className="size-4" /> Add Meeting</Button>
      </div>

      {ms.length === 0 ? (
        <Card className="p-10 items-center text-center">
          <CalendarDays className="size-10 text-muted-foreground/50 mx-auto" />
          <h3 className="mt-3 font-medium">No meetings yet</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto mt-1">
            Add a meeting with its agenda. After it happens, paste the transcript and let AI pull out the action items.
          </p>
          <Button className="mt-4 gap-1.5" onClick={() => openMeeting()}><Plus className="size-4" /> Add Meeting</Button>
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {ms.map((m) => {
            const tasks = ledger.tasks.filter((t) => m.taskIds.includes(t.id));
            return (
              <Card key={m.id} className="p-4 gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium flex items-center gap-2 flex-wrap">
                      {m.title}
                      {m.done && (
                        <Badge className="bg-forest/15 text-forest border-0 font-normal">
                          ✓ Completed{m.completedAt ? ` ${m.completedAt}` : ""}
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">{fmtDT(m.datetime)}{m.location ? ` · ${m.location}` : ""}</div>
                    {m.attendees.length > 0 && <div className="text-xs text-muted-foreground mt-0.5">👥 {m.attendees.join(", ")}</div>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" className="size-8" title={m.done ? "Reopen" : "Mark completed"}
                      onClick={() => run(() => saveMeeting({ ...m, done: !m.done, completedAt: !m.done ? todayISO() : null }), !m.done ? "Marked completed." : undefined)}>
                      {m.done ? <RotateCcw className="size-4" /> : <CheckCircle2 className="size-4" />}
                    </Button>
                    {m.datetime && (
                      <Button variant="ghost" size="icon" className="size-8" title="Add to Google Calendar"
                        onClick={() => calendarAdd([{ summary: "Meeting: " + m.title, description: [m.agenda, m.attendees.length ? "Attendees: " + m.attendees.join(", ") : "", m.summary].filter(Boolean).join("\n\n"), start: m.datetime, location: m.location }])}>
                        <CalendarPlus className="size-4" />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => openMeeting(m.id)}><Pencil className="size-4" /></Button>
                    <Button variant="ghost" size="icon" className="size-8"
                      onClick={() => { if (confirm(`Delete meeting "${m.title}"?`)) run(() => deleteMeeting(m.id), "Meeting deleted."); }}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>

                {m.agenda && <Section label="Agenda" text={m.agenda} />}
                {m.summary && <Section label="AI Summary" text={m.summary} />}
                {tasks.length > 0 && (
                  <div>
                    <div className="eyebrow mb-1">Action items ({tasks.length})</div>
                    <div className="space-y-1">
                      {tasks.map((t) => (
                        <div key={t.id} className="text-sm text-muted-foreground">
                          {t.status === "done" ? "✓" : "○"} {t.title}{t.assignees.length ? ` — ${t.assignees.join(", ")}` : ""}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openMeetingProcess(m.id)}>
                    <Sparkles className="size-4" /> {m.processedAt ? "Re-process" : "Process with AI"}
                  </Button>
                  <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => openTask({ prefill: { assignees: m.attendees, meetingId: m.id } })}>
                    <Plus className="size-4" /> Follow-up task
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Section({ label, text }: { label: string; text: string }) {
  return (
    <div className="border-t pt-2">
      <div className="eyebrow mb-1">{label}</div>
      <div className="text-sm whitespace-pre-wrap text-muted-foreground">{text}</div>
    </div>
  );
}
