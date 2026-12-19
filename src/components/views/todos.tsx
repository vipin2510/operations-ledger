"use client";

import { useState } from "react";
import { Plus, Pencil, Trash2, MessageCircle, GripVertical, Check, Info } from "lucide-react";
import { useLedger } from "../ledger-context";
import { saveTask, deleteTask, reorderTasks } from "@/app/actions";
import { formatDueDate, PRIO_LABEL, todayISO } from "@/lib/helpers";
import type { Task } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const PRIO_STYLE: Record<string, string> = {
  high: "bg-destructive/15 text-destructive",
  normal: "bg-muted text-muted-foreground",
  low: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
};
const DUE_STYLE: Record<string, string> = {
  overdue: "text-destructive",
  today: "text-copper font-medium",
  soon: "text-amber",
  future: "text-muted-foreground",
};

export function TodosView() {
  const { ledger, openTask, whatsappTo, personByName, run } = useLedger();
  const [showDone, setShowDone] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  const byOrder = (a: Task, b: Task) => a.order - b.order || (a.due || "9999").localeCompare(b.due || "9999");
  const open = ledger.tasks.filter((t) => t.status !== "done");
  const done = ledger.tasks.filter((t) => t.status === "done").sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""));

  const bucket: Record<string, Task[]> = { overdue: [], today: [], upcoming: [], none: [] };
  for (const t of open) {
    const d = t.due ? formatDueDate(t.due) : null;
    if (!d) bucket.none.push(t);
    else if (d.status === "overdue") bucket.overdue.push(t);
    else if (d.status === "today") bucket.today.push(t);
    else bucket.upcoming.push(t);
  }
  Object.values(bucket).forEach((a) => a.sort(byOrder));

  function toggle(t: Task) {
    if (t.status === "done") {
      run(() => saveTask({ ...t, status: "open", completedAt: null }));
      return;
    }
    const d = t.due ? formatDueDate(t.due) : null;
    let delayReason = t.delayReason;
    if (d?.status === "overdue") {
      const reason = prompt(`"${t.title}" is overdue. Why was it delayed? (required)`, t.delayReason || "");
      if (reason === null) return;
      if (!reason.trim()) return;
      delayReason = reason.trim();
    }
    run(() => saveTask({ ...t, status: "done", completedAt: todayISO(), delayReason }), "Task completed.");
    if (confirm("Add a follow-up task?")) {
      openTask({ prefill: { title: "", assignees: t.assignees, projectId: t.projectId } });
    }
  }

  function cyclePrio(t: Task) {
    const next = { low: "normal", normal: "high", high: "low" }[t.priority] as Task["priority"];
    run(() => saveTask({ ...t, priority: next }));
  }

  function onDrop(target: Task) {
    if (!dragId || dragId === target.id) return;
    const ordered = [...open].sort(byOrder);
    const from = ordered.findIndex((t) => t.id === dragId);
    const to = ordered.findIndex((t) => t.id === target.id);
    if (from < 0 || to < 0) return;
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    setDragId(null);
    run(() => reorderTasks(ordered.map((t) => t.id)));
  }

  const row = (t: Task) => {
    const d = t.due ? formatDueDate(t.due) : null;
    const who = t.assignees.find((a) => personByName(a)?.phone);
    const p = t.projectId ? ledger.projects.find((x) => x.id === t.projectId) : null;
    const meta = [t.assignees.length ? "👤 " + t.assignees.join(", ") : "", p?.name, t.source === "meeting" && "from meeting"]
      .filter(Boolean).join(" · ");
    return (
      <div
        key={t.id}
        draggable
        onDragStart={() => setDragId(t.id)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => onDrop(t)}
        className="flex items-center gap-2.5 px-3 py-2.5 border-b last:border-b-0 group"
      >
        <GripVertical className="size-4 text-muted-foreground/40 cursor-grab shrink-0" />
        <button
          onClick={() => toggle(t)}
          className="size-5 rounded-full border grid place-items-center shrink-0 hover:border-forest"
          title="Complete"
        >
          {t.status === "done" && <Check className="size-3.5 text-forest" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-sm flex items-center gap-2">
            <button
              onClick={() => cyclePrio(t)}
              className={cn("rounded px-1.5 py-0.5 text-[10px] font-mono uppercase shrink-0", PRIO_STYLE[t.priority])}
              title="Click to change priority"
            >
              {PRIO_LABEL[t.priority]}
            </button>
            <span className="truncate">{t.title}</span>
          </div>
          {(meta || t.delayReason) && (
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {meta}
              {t.delayReason && <span className="text-destructive">{meta ? " · " : ""}delayed: {t.delayReason}</span>}
            </div>
          )}
        </div>
        <div className={cn("text-xs shrink-0 font-mono", d ? DUE_STYLE[d.status] : "text-muted-foreground/60")}>
          {t.due ? d!.text : "No date"}
        </div>
        {who && (
          <Button variant="ghost" size="icon" className="size-8 shrink-0" title="WhatsApp assignee"
            onClick={() => whatsappTo(who, `Hi ${who}, regarding: ${t.title}${p ? ` — project "${p.name}"` : ""}${t.due ? `. Expected by ${t.due}` : ""}.`)}>
            <MessageCircle className="size-4 text-[#25D366]" />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="size-8 shrink-0 opacity-0 group-hover:opacity-100" onClick={() => openTask({ editId: t.id })}>
          <Pencil className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" className="size-8 shrink-0 opacity-0 group-hover:opacity-100"
          onClick={() => { if (confirm(`Delete task "${t.title}"?`)) run(() => deleteTask(t.id), "Task deleted."); }}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    );
  };

  const group = (label: string, arr: Task[], tone?: string) =>
    arr.length ? (
      <div key={label}>
        <div className="flex items-center justify-between px-1 pt-4 pb-1.5">
          <div className={cn("text-xs font-semibold uppercase tracking-wide", tone)}>{label}</div>
          <div className="text-xs text-muted-foreground font-mono">{arr.length}</div>
        </div>
        <Card className="p-0 gap-0 overflow-hidden">{arr.map(row)}</Card>
      </div>
    ) : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="eyebrow">Loose ends</div>
          <h2 className="text-xl font-semibold tracking-tight">Todos &amp; Tasks</h2>
        </div>
        <div className="flex gap-2">
          {done.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setShowDone((s) => !s)}>
              {showDone ? "Hide completed" : `Completed (${done.length})`}
            </Button>
          )}
          <Button onClick={() => openTask()} className="gap-1.5"><Plus className="size-4" /> Add Task</Button>
        </div>
      </div>
      <div className="rounded-lg border bg-paper2 px-4 py-2.5 text-xs text-muted-foreground flex items-start gap-2">
        <Info className="size-4 mt-0.5 shrink-0 text-copper" />
        <div>
          Todos are stand-alone things to do that aren’t a project yet — e.g. <strong>“Call Railtel”</strong> or{" "}
          <strong>“Ask Mayank sir about the Railtel project”</strong>. Project steps live inside each project, not here.
        </div>
      </div>

      {open.length === 0 && (
        <Card className="p-10 items-center text-center text-sm text-muted-foreground">
          {done.length === 0 ? "No stand-alone tasks yet. Add one with “Add Task”." : "All caught up — no open tasks. 🎉"}
        </Card>
      )}
      {group("Overdue", bucket.overdue, "text-destructive")}
      {group("Today", bucket.today, "text-copper")}
      {group("Upcoming", bucket.upcoming)}
      {group("No date", bucket.none)}
      {showDone && group("Completed", done)}
    </div>
  );
}
