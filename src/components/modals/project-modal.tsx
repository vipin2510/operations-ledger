"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useLedger } from "../ledger-context";
import { saveProject } from "@/app/actions";
import { formatINR, indianGroup, parseDigits } from "@/lib/helpers";
import type { Project, Step, Status } from "@/lib/types";

interface FirmRow { firm: string; value: string }

export function ProjectModal({
  state, onClose,
}: {
  state: { open: boolean; editId?: string; pipeline?: string };
  onClose: () => void;
}) {
  const { ledger, peopleNames, run } = useLedger();
  const editing = state.editId ? ledger.projects.find((p) => p.id === state.editId) : null;
  const targetPipeline = editing?.pipeline || state.pipeline || ledger.pipelines[0]?.key || "ai";

  const [name, setName] = useState(editing?.name ?? "");
  const [pipeline, setPipeline] = useState(targetPipeline);
  const [client, setClient] = useState(editing?.client ?? "");
  const [contact, setContact] = useState(editing?.contact ?? "");
  const [status, setStatus] = useState<Status>(editing?.status ?? "pipeline");
  const [assignee, setAssignee] = useState(editing?.assignee ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [stepText, setStepText] = useState(editing?.nextStep ?? "");
  const [stepDue, setStepDue] = useState(editing?.nextDue ?? "");
  const [firms, setFirms] = useState<FirmRow[]>(
    editing && editing.firms.length
      ? editing.firms.map((f) => ({ firm: f.firm, value: f.value ? indianGroup(f.value) : "" }))
      : [{ firm: "", value: "" }],
  );

  const total = firms.reduce((s, f) => s + parseDigits(f.value), 0);

  function setFirm(i: number, patch: Partial<FirmRow>) {
    setFirms((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function addFirm() {
    setFirms((rows) => [...rows, { firm: "", value: "" }]);
  }
  function removeFirm(i: number) {
    setFirms((rows) => (rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ firm: "", value: "" }]));
  }

  function submit() {
    const nm = name.trim();
    if (!nm) {
      toast.warning("Project name is required.");
      return;
    }
    const cleanFirms = firms
      .map((f) => ({ firm: f.firm.trim(), value: parseDigits(f.value) }))
      .filter((f) => f.firm || f.value)
      .map((f, i) => ({ id: "", firm: f.firm, value: f.value, _i: i }))
      .map(({ id, firm, value }) => ({ id, firm, value }));

    // steps: edit first open step, else add, else seed one (new project)
    let steps: Step[] = editing ? editing.steps.map((s) => ({ ...s })) : [];
    const st = stepText.trim();
    const firstOpenIdx = steps.findIndex((s) => !s.done);
    if (st && firstOpenIdx >= 0) {
      steps[firstOpenIdx] = { ...steps[firstOpenIdx], text: st, due: stepDue };
    } else if (st) {
      steps.push({ id: "", text: st, assignee: assignee.trim(), due: stepDue, done: false, doneAt: null });
    }

    // stage remap on section move
    let stages = editing ? { ...editing.stages } : {};
    if (editing && pipeline !== editing.pipeline) {
      const valid = new Set((ledger.pipelines.find((p) => p.key === pipeline)?.stages ?? []).map((s) => s.id));
      stages = Object.fromEntries(Object.entries(stages).filter(([k]) => valid.has(k)));
    }

    const project: Project = {
      id: editing?.id ?? "",
      pipeline,
      name: nm,
      client: client.trim(),
      contact: contact.trim(),
      status,
      assignee: assignee.trim(),
      notes: notes.trim(),
      createdAt: editing?.createdAt ?? "",
      updatedAt: "",
      firms: cleanFirms,
      steps,
      stages,
      value: total,
      nextStep: "",
      nextDue: "",
    };
    run(() => saveProject(project), editing ? "Project saved." : "Project added.");
    onClose();
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="eyebrow">{editing ? "Edit project" : "New project"}</div>
          <DialogTitle>{editing ? "Edit Project" : "Add Project"}</DialogTitle>
        </DialogHeader>
        <datalist id="people-list-proj">{peopleNames.map((n) => <option key={n} value={n} />)}</datalist>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="f_name">Project name *</Label>
            <Input id="f_name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. India International Trade Fair" />
          </div>

          {editing && (
            <div className="space-y-1.5">
              <Label>Section <span className="text-muted-foreground font-normal">(move to another head)</span></Label>
              <Select value={pipeline} onValueChange={(v) => v && setPipeline(v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ledger.pipelines.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="f_client">Client / Department</Label>
            <Input id="f_client" value={client} onChange={(e) => setClient(e.target.value)} placeholder="e.g. CG Forest Department" />
          </div>

          {/* Firms editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Firms &amp; values <span className="text-muted-foreground font-normal">(one row per firm — total = sum)</span></Label>
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1" onClick={addFirm}><Plus className="size-3.5" /> Firm</Button>
            </div>
            <div className="space-y-2">
              {firms.map((f, i) => (
                <div key={i} className="grid grid-cols-[1.6fr_1fr_auto] gap-2 items-center">
                  <Input value={f.firm} onChange={(e) => setFirm(i, { firm: e.target.value })} placeholder="Firm (e.g. Bhavin Service)" />
                  <Input className="font-mono" inputMode="numeric" value={f.value}
                    onChange={(e) => setFirm(i, { value: indianGroup(e.target.value) })} placeholder="Value ₹" />
                  <Button type="button" variant="ghost" size="icon" className="size-9" onClick={() => removeFirm(i)}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t pt-2 text-sm">
              <span className="text-muted-foreground">Total value</span>
              <span className="font-mono font-semibold">{total ? `₹${indianGroup(total)} · ${formatINR(total)}` : "—"}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="f_contact">Contact person</Label>
              <Input id="f_contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="e.g. Ramvichar ji" />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={(v) => v && setStatus(v as Status)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pipeline">In Pipeline</SelectItem>
                  <SelectItem value="sanctioned">Sanctioned (won)</SelectItem>
                  <SelectItem value="completed">Completed (received)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="border-t pt-4 space-y-4">
            <div className="eyebrow">Action tracking</div>
            <div className="space-y-1.5">
              <Label htmlFor="f_assignee">Owner <span className="text-muted-foreground font-normal">(who owns this on your side)</span></Label>
              <Input id="f_assignee" list="people-list-proj" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="e.g. Vipin ji, Myself" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="f_step">{editing ? "Current / next step" : "First step"}</Label>
                <Input id="f_step" value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder="e.g. Get printing quote" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="f_due">Expected by</Label>
                <Input id="f_due" type="date" className="font-mono" value={stepDue} onChange={(e) => setStepDue(e.target.value)} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Add more steps after saving — expand the project row.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="f_notes">Notes</Label>
            <Textarea id="f_notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Key details, blockers, history…" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{editing ? "Save Changes" : "Add Project"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
