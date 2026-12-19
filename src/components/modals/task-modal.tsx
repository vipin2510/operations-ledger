"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useLedger, type TaskPrefill } from "../ledger-context";
import { saveTask } from "@/app/actions";
import type { Task, Priority } from "@/lib/types";

export function TaskModal({
  state, onClose,
}: {
  state: { open: boolean; editId?: string; prefill?: TaskPrefill };
  onClose: () => void;
}) {
  const { ledger, peopleNames, run } = useLedger();
  const existing = state.editId ? ledger.tasks.find((t) => t.id === state.editId) : null;
  const pre = existing || state.prefill || null;

  const [title, setTitle] = useState(pre?.title ?? "");
  const [assignees, setAssignees] = useState((pre?.assignees ?? []).join(", "));
  const [priority, setPriority] = useState<Priority>((pre?.priority as Priority) ?? "normal");
  const [due, setDue] = useState(existing?.due ?? "");
  const [projectId, setProjectId] = useState(pre?.projectId ?? "none");

  function submit() {
    const ttl = title.trim();
    if (!ttl) {
      toast.warning("Task needs a title.");
      return;
    }
    const names = assignees.split(",").map((s) => s.trim()).filter(Boolean);
    const pid = projectId === "none" ? null : projectId;
    const proj = pid ? ledger.projects.find((p) => p.id === pid) : null;
    const meetingId = state.prefill?.meetingId ?? existing?.meetingId ?? null;
    const task: Task = {
      id: existing?.id ?? "",
      title: ttl,
      assignees: names,
      priority,
      order: existing?.order ?? (ledger.tasks.reduce((m, t) => Math.max(m, t.order), 0) + 1),
      due,
      status: existing?.status ?? "open",
      projectId: pid,
      pipeline: proj ? proj.pipeline : existing?.pipeline ?? null,
      meetingId,
      source: existing?.source ?? (meetingId ? "meeting" : "manual"),
      delayReason: existing?.delayReason ?? null,
      notifiedAt: existing?.notifiedAt ?? null,
      completedAt: existing?.completedAt ?? null,
      createdAt: existing?.createdAt ?? "",
    };
    run(() => saveTask(task), existing ? "Task saved." : "Task added.");
    onClose();
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="eyebrow">{existing ? "Edit task" : state.prefill ? "Follow-up task" : "New task"}</div>
          <DialogTitle>{existing ? "Edit Task" : "Add Task"}</DialogTitle>
        </DialogHeader>
        <datalist id="people-list">
          {peopleNames.map((n) => <option key={n} value={n} />)}
        </datalist>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tk_title">Task *</Label>
            <Input id="tk_title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tk_assignees">Assigned to <span className="text-muted-foreground font-normal">(comma-separated)</span></Label>
            <Input id="tk_assignees" list="people-list" value={assignees} onChange={(e) => setAssignees(e.target.value)} placeholder="e.g. Vipin ji, Aman ji" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => v && setPriority(v as Priority)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tk_due">Due</Label>
              <Input id="tk_due" type="date" className="font-mono" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Linked project</Label>
            <Select value={projectId ?? "none"} onValueChange={(v) => v && setProjectId(v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— none —</SelectItem>
                {ledger.projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{existing ? "Save" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
