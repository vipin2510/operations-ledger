"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLedger } from "../ledger-context";
import { savePipeline, deletePipeline } from "@/app/actions";
import type { Stage, Pipeline } from "@/lib/types";

const TEMPLATES: Record<string, Stage[]> = {
  generic: [
    { id: "lead", label: "Lead", full: "Lead Identified" },
    { id: "contacted", label: "Contacted", full: "Contacted / Discussion" },
    { id: "proposal", label: "Proposal", full: "Proposal Sent" },
    { id: "won", label: "Won", full: "Approved / Won" },
    { id: "delivered", label: "Delivered", full: "Delivered" },
    { id: "paid", label: "Paid", full: "Payment Received" },
  ],
};

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "section";
}

export function SectionModal({ state, onClose }: { state: { open: boolean; editKey?: string }; onClose: () => void }) {
  const { ledger, run } = useLedger();
  const editing = state.editKey ? ledger.pipelines.find((p) => p.key === state.editKey) : null;

  const [label, setLabel] = useState(editing?.label ?? "");
  const [template, setTemplate] = useState("generic");
  const [stages, setStages] = useState<Stage[]>(
    editing ? editing.stages.map((s) => ({ ...s })) : TEMPLATES.generic.map((s) => ({ ...s })),
  );

  function applyTemplate(key: string) {
    setTemplate(key);
    if (key === "generic") setStages(TEMPLATES.generic.map((s) => ({ ...s })));
    else {
      const src = ledger.pipelines.find((p) => p.key === key);
      if (src) setStages(src.stages.map((s) => ({ ...s })));
    }
  }

  function setStage(i: number, patch: Partial<Stage>) {
    setStages((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function submit() {
    const lbl = label.trim();
    if (!lbl) {
      toast.warning("Section needs a name.");
      return;
    }
    const clean = stages.filter((s) => s.label.trim()).map((s) => ({
      id: s.id || slugify(s.label),
      label: s.label.trim(),
      full: (s.full || s.label).trim(),
    }));
    if (!clean.length) {
      toast.warning("Add at least one stage.");
      return;
    }
    let key = editing?.key;
    if (!key) {
      key = slugify(lbl);
      const existingKeys = new Set(ledger.pipelines.map((p) => p.key));
      let k = key, n = 2;
      while (existingKeys.has(k)) k = `${key}_${n++}`;
      key = k;
    }
    const pipeline: Pipeline = {
      key, label: lbl, icon: editing?.icon ?? "building", examples: editing?.examples ?? [], stages: clean,
    };
    run(() => savePipeline(pipeline), editing ? "Section saved." : "Section created.");
    onClose();
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="eyebrow">{editing ? "Edit section" : "New section"}</div>
          <DialogTitle>{editing ? `Edit ${editing.label}` : "Add Section"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sec_name">Name *</Label>
            <Input id="sec_name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Consulting" />
          </div>
          {!editing && (
            <div className="space-y-1.5">
              <Label>Start from template</Label>
              <Select value={template} onValueChange={(v) => v && applyTemplate(v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="generic">Generic (Lead → Paid)</SelectItem>
                  {ledger.pipelines.map((p) => <SelectItem key={p.key} value={p.key}>Copy: {p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Stages</Label>
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1" onClick={() => setStages((r) => [...r, { id: "", label: "", full: "" }])}>
                <Plus className="size-3.5" /> Stage
              </Button>
            </div>
            {stages.map((s, i) => (
              <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] gap-2 items-center">
                <Input value={s.label} onChange={(e) => setStage(i, { label: e.target.value })} placeholder="Short" />
                <Input value={s.full} onChange={(e) => setStage(i, { full: e.target.value })} placeholder="Full label" />
                <Button type="button" variant="ghost" size="icon" className="size-9" onClick={() => setStages((r) => r.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter className="justify-between sm:justify-between">
          {editing ? (
            <Button variant="ghost" className="text-destructive hover:text-destructive"
              onClick={() => { run(() => deletePipeline(editing.key), "Section deleted."); onClose(); }}>
              Delete section
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={submit}>{editing ? "Save" : "Create"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
