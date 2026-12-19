"use client";

import { useState } from "react";
import {
  ChevronDown, ChevronUp, Pencil, Trash2, Plus, Check, MessageCircle, Settings2, AlertTriangle, Sparkles,
} from "lucide-react";
import { useLedger } from "../ledger-context";
import { saveProject, deleteProject, setStage, setProjectStatus } from "@/app/actions";
import { formatINR, getHealth, STATUS_LABEL, isValidISO, formatDueDate } from "@/lib/helpers";
import type { Project, Step, StageStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<string, string> = {
  pipeline: "bg-muted text-muted-foreground",
  sanctioned: "bg-amber/15 text-amber",
  completed: "bg-forest/15 text-forest",
};

export function MatrixView({ pipelineKey }: { pipelineKey: string }) {
  const { ledger, openProject, openSection } = useLedger();
  const pipeline = ledger.pipelines.find((p) => p.key === pipelineKey);
  const projects = ledger.projects.filter((p) => p.pipeline === pipelineKey);
  if (!pipeline) return null;

  const stats = {
    total: projects.length,
    active: projects.filter((p) => !getHealth(p, pipeline).isComplete).length,
    stuck: projects.filter((p) => getHealth(p, pipeline).isStale).length,
    missed: projects.filter((p) => getHealth(p, pipeline).missedSet.size > 0).length,
    value: projects.reduce((s, p) => s + p.value, 0),
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="eyebrow">Head</div>
          <h2 className="text-xl font-semibold tracking-tight">{pipeline.label}</h2>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openSection(pipeline.key)}>
            <Settings2 className="size-4" /> Edit section
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => openProject({ pipeline: pipeline.key })}>
            <Plus className="size-4" /> Add Project
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Active" value={`${stats.active}`} sub={`of ${stats.total}`} />
        <StatCard label="Pipeline value" value={formatINR(stats.value)} mono />
        <StatCard label="Stuck (14d+)" value={`${stats.stuck}`} tone={stats.stuck ? "text-amber" : undefined} />
        <StatCard label="Missed steps" value={`${stats.missed}`} tone={stats.missed ? "text-destructive" : undefined} />
      </div>

      {projects.length === 0 ? (
        <div className="rounded-lg border p-10 text-center">
          <h3 className="font-medium">No projects yet in {pipeline.label}</h3>
          <p className="text-sm text-muted-foreground mt-1">Add the engagements already in flight.</p>
          {pipeline.examples.length > 0 && (
            <div className="flex flex-wrap gap-1.5 justify-center mt-3">
              {pipeline.examples.map((e) => <Badge key={e} variant="secondary" className="font-normal">{e}</Badge>)}
            </div>
          )}
          <Button className="mt-4 gap-1.5" onClick={() => openProject({ pipeline: pipeline.key })}>
            <Plus className="size-4" /> Add First Project
          </Button>
        </div>
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <div className="min-w-[760px]">
            <HeaderRow pipeline={pipeline} />
            {projects.map((p, i) => (
              <MatrixRow key={p.id} project={p} index={i} pipeline={pipeline} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function gridCols(stageCount: number) {
  return { gridTemplateColumns: `36px minmax(200px,1.6fr) 96px repeat(${stageCount}, minmax(64px,1fr)) 64px 36px` };
}

function HeaderRow({ pipeline }: { pipeline: { stages: { id: string; label: string }[] } }) {
  return (
    <div className="grid items-center border-b bg-paper2 text-[10px] uppercase tracking-wide text-muted-foreground font-mono" style={gridCols(pipeline.stages.length)}>
      <div className="px-2 py-2">#</div>
      <div className="px-2 py-2">Project</div>
      <div className="px-2 py-2 text-right">Value</div>
      {pipeline.stages.map((s) => <div key={s.id} className="px-1 py-2 text-center">{s.label}</div>)}
      <div className="px-1 py-2 text-center">Idle</div>
      <div />
    </div>
  );
}

function MatrixRow({ project, index, pipeline }: { project: Project; index: number; pipeline: { key: string; stages: { id: string; label: string; full: string }[] } }) {
  const { run, openProject } = useLedger();
  const [open, setOpen] = useState(false);
  const h = getHealth(project, pipeline as never);

  function cycleStage(stageId: string) {
    const cur = project.stages[stageId]?.status;
    const next: StageStatus | null = cur === "done" ? null : cur === "in_progress" ? "done" : "in_progress";
    run(() => setStage(project.id, stageId, next));
  }

  function cycleStatus() {
    const next = { pipeline: "sanctioned", sanctioned: "completed", completed: "pipeline" }[project.status] as Project["status"];
    run(() => setProjectStatus(project.id, next));
  }

  return (
    <div className={cn("border-b last:border-b-0", open && "bg-paper2/50")}>
      <div className="grid items-center" style={gridCols(pipeline.stages.length)}>
        <div className="px-2 py-3 text-xs font-mono text-muted-foreground">{String(index + 1).padStart(2, "0")}</div>
        <button className="px-2 py-3 text-left min-w-0" onClick={() => setOpen((o) => !o)}>
          <div className="font-medium text-sm flex items-center gap-1.5 flex-wrap">
            <span className="truncate">{project.name}</span>
            {project.firms.length > 1 ? (
              <Badge variant="secondary" className="font-normal" title={project.firms.map((f) => `${f.firm}: ${formatINR(f.value)}`).join("\n")}>
                {project.firms.length} firms
              </Badge>
            ) : project.firms[0]?.firm ? (
              <Badge variant="secondary" className="font-normal">{project.firms[0].firm}</Badge>
            ) : null}
            <span
              role="button"
              onClick={(e) => { e.stopPropagation(); cycleStatus(); }}
              className={cn("rounded px-1.5 py-0.5 text-[10px] font-mono uppercase", STATUS_STYLE[project.status])}
              title="Click to change status"
            >
              {STATUS_LABEL[project.status]}
            </span>
            {h.missedSet.size > 0 && <AlertTriangle className="size-3.5 text-destructive" />}
            {h.isComplete && <Sparkles className="size-3.5 text-forest" />}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5 truncate">
            {project.client || "—"}{project.nextStep ? ` · next: ${project.nextStep}` : ""}
          </div>
        </button>
        <div className="px-2 py-3 text-right text-sm font-mono">{formatINR(project.value)}</div>
        {pipeline.stages.map((s) => {
          const cell = project.stages[s.id];
          return (
            <button
              key={s.id}
              onClick={() => cycleStage(s.id)}
              title={`${s.full}${cell?.date ? " · " + cell.date : ""}`}
              className="py-3 grid place-items-center"
            >
              <span
                className={cn(
                  "size-6 rounded-md grid place-items-center text-[10px] transition-colors",
                  cell?.status === "done" && "bg-primary text-primary-foreground",
                  cell?.status === "in_progress" && "ring-2 ring-copper/60 text-copper",
                  !cell && "bg-muted/60 hover:bg-muted",
                )}
              >
                {cell?.status === "done" ? <Check className="size-3.5" /> : cell?.status === "in_progress" ? "·" : ""}
              </span>
            </button>
          );
        })}
        <div className="py-3 text-center text-xs font-mono">
          <span className={cn(h.isComplete ? "text-forest" : h.isStale ? "text-amber" : "text-muted-foreground")}>
            {h.isComplete ? "done" : h.idleDays === null ? "—" : `${h.idleDays}d`}
          </span>
        </div>
        <button className="py-3 grid place-items-center text-muted-foreground" onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
      </div>

      {open && <RowDetail project={project} pipeline={pipeline} health={h} onEdit={() => openProject({ editId: project.id })} onDelete={() => { if (confirm(`Delete "${project.name}"? This cannot be undone.`)) run(() => deleteProject(project.id), "Project deleted."); }} />}
    </div>
  );
}

function RowDetail({
  project, pipeline, health, onEdit, onDelete,
}: {
  project: Project;
  pipeline: { stages: { id: string; label: string }[] };
  health: ReturnType<typeof getHealth>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="px-4 py-4 grid gap-4 md:grid-cols-2 border-t bg-paper2/40">
      <div className="space-y-3">
        <Detail label={project.firms.length > 1 ? "Firms" : "Firm"}>
          {project.firms.length ? (
            <div className="space-y-0.5">
              {project.firms.map((f) => (
                <div key={f.id}>{f.firm || "—"} <span className="text-muted-foreground font-mono text-xs">{formatINR(f.value)}</span></div>
              ))}
            </div>
          ) : "—"}
        </Detail>
        <Detail label="Contact">{project.contact || "—"}</Detail>
        <Detail label={project.firms.length > 1 ? "Value (total)" : "Value"}><span className="font-mono">{formatINR(project.value)}</span></Detail>
        <Detail label="Owner">{project.assignee || "—"}</Detail>
        <div>
          <div className="eyebrow mb-1">Progress</div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-primary rounded-full" style={{ width: `${health.progressPct}%` }} />
          </div>
          <div className="text-[11px] text-muted-foreground mt-1 font-mono">
            {health.progressPct}% — {pipeline.stages.length - health.activeIdx} stage(s) remaining
          </div>
        </div>
        {project.notes && <Detail label="Notes"><span className="whitespace-pre-wrap">{project.notes}</span></Detail>}
      </div>

      <div className="space-y-3">
        <StepsEditor project={project} />
        <div className="flex gap-2 pt-1">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onEdit}><Pencil className="size-4" /> Edit full</Button>
          <Button variant="ghost" size="sm" className="gap-1.5 text-destructive hover:text-destructive" onClick={onDelete}><Trash2 className="size-4" /> Delete</Button>
        </div>
      </div>
    </div>
  );
}

function StepsEditor({ project }: { project: Project }) {
  const { run, personByName, whatsappTo } = useLedger();
  const [text, setText] = useState("");
  const [who, setWho] = useState("");
  const [due, setDue] = useState("");
  const openCount = project.steps.filter((s) => !s.done).length;

  function persist(steps: Step[]) {
    run(() => saveProject({ ...project, steps }));
  }
  function addStep() {
    if (!text.trim()) return;
    persist([...project.steps, { id: "", text: text.trim(), assignee: who.trim(), due: isValidISO(due) ? due : "", done: false, doneAt: null }]);
    setText(""); setWho(""); setDue("");
  }
  function toggle(s: Step) {
    persist(project.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done, doneAt: !x.done ? new Date().toISOString().slice(0, 10) : null } : x)));
  }
  function remove(s: Step) {
    persist(project.steps.filter((x) => x.id !== s.id));
  }

  return (
    <div>
      <div className="eyebrow mb-1.5">Steps{project.steps.length ? ` (${openCount} open / ${project.steps.length})` : ""}</div>
      <div className="rounded-md border divide-y">
        {project.steps.length === 0 && (
          <div className="px-3 py-2 text-xs text-muted-foreground">No steps yet. Add what needs doing — assign each to a person and ping them on WhatsApp.</div>
        )}
        {project.steps.map((s) => {
          const assignee = s.assignee || project.assignee;
          const phone = assignee ? personByName(assignee)?.phone : null;
          const d = s.due && !s.done ? formatDueDate(s.due) : null;
          return (
            <div key={s.id} className={cn("flex items-center gap-2 px-3 py-2", s.done && "opacity-60")}>
              <button onClick={() => toggle(s)} className="size-5 rounded-full border grid place-items-center shrink-0 hover:border-forest">
                {s.done && <Check className="size-3.5 text-forest" />}
              </button>
              <div className="min-w-0 flex-1">
                <div className={cn("text-sm", s.done && "line-through")}>{s.text}</div>
                <div className="text-[11px] text-muted-foreground">
                  {assignee ? `👤 ${assignee}` : "Unassigned"}
                  {s.due ? ` · ${s.done ? s.due : d?.text}` : ""}
                  {s.done && s.doneAt ? ` · done ${s.doneAt}` : ""}
                </div>
              </div>
              {phone && !s.done && (
                <Button variant="ghost" size="icon" className="size-7 shrink-0" title={`WhatsApp ${assignee}`}
                  onClick={() => whatsappTo(assignee, `Hi ${assignee}, regarding project "${project.name}": ${s.text}${s.due ? `. Expected by ${s.due}` : ""}.`)}>
                  <MessageCircle className="size-4 text-[#25D366]" />
                </Button>
              )}
              <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={() => remove(s)}><Trash2 className="size-4" /></Button>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2 mt-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a step — e.g. Get printing quote" onKeyDown={(e) => e.key === "Enter" && addStep()} />
        <Button variant="secondary" className="gap-1" onClick={addStep}><Plus className="size-4" /> Add</Button>
        <Input list="people-list-proj" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Assign to" className="text-sm" />
        <Input type="date" className="font-mono w-[150px]" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="eyebrow mb-0.5">{label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

function StatCard({ label, value, sub, mono, tone }: { label: string; value: string; sub?: string; mono?: boolean; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-semibold", mono && "font-mono", tone)}>
        {value} {sub && <span className="text-xs text-muted-foreground font-normal font-sans">{sub}</span>}
      </div>
    </div>
  );
}
