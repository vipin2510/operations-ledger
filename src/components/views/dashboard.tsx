"use client";

import { Check, MessageCircle, ArrowRight } from "lucide-react";
import { useLedger } from "../ledger-context";
import { saveProject } from "@/app/actions";
import { formatINR, formatDueDate, getHealth, firstOpenStep, todayISO } from "@/lib/helpers";
import { PipelineIcon } from "../pipeline-icon";
import type { Project } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function DashboardView() {
  const { ledger, goTo, run, personByName, whatsappTo } = useLedger();
  const { projects, pipelines } = ledger;

  const totalValue = projects.reduce((s, p) => s + p.value, 0);
  const closedValue = projects
    .filter((p) => getHealth(p, pipelines.find((x) => x.key === p.pipeline)).isComplete)
    .reduce((s, p) => s + p.value, 0);

  // Next steps grouped by owner
  const withNext = projects.filter((p) => p.nextStep);
  const groups = new Map<string, Project[]>();
  for (const p of withNext) {
    const key = p.assignee || "Unassigned";
    const arr = groups.get(key) ?? [];
    arr.push(p);
    groups.set(key, arr);
  }

  function completeNext(p: Project) {
    const fo = firstOpenStep(p);
    if (!fo) return;
    const steps = p.steps.map((s) => (s.id === fo.id ? { ...s, done: true, doneAt: todayISO() } : s));
    const next = prompt(`Done ✓  Next step for "${p.name}" (leave blank if none):`, "");
    if (next && next.trim()) steps.push({ id: "", text: next.trim(), assignee: p.assignee, due: "", done: false, doneAt: null });
    run(() => saveProject({ ...p, steps }), "Step marked done.");
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-4 gap-1">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Projects</div>
          <div className="text-2xl font-semibold">{projects.length}</div>
        </Card>
        <Card className="p-4 gap-1">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Pipeline value</div>
          <div className="text-2xl font-semibold font-mono">{formatINR(totalValue)}</div>
        </Card>
        <Card className="p-4 gap-1">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Closed value</div>
          <div className="text-2xl font-semibold font-mono text-forest">{formatINR(closedValue)}</div>
        </Card>
      </div>

      {/* Pipeline cards */}
      <div>
        <div className="eyebrow mb-2">Heads</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pipelines.map((p) => {
            const list = projects.filter((x) => x.pipeline === p.key);
            const val = list.reduce((s, x) => s + x.value, 0);
            return (
              <button key={p.key} onClick={() => goTo(p.key)} className="text-left">
                <Card className="p-4 gap-2 hover:border-copper/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-medium">
                      <PipelineIcon icon={p.icon} className="size-4 text-copper" /> {p.label}
                    </div>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-muted-foreground">{list.length} project{list.length === 1 ? "" : "s"}</span>
                    <span className="font-mono font-semibold">{formatINR(val)}</span>
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      </div>

      {/* Next steps by owner */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="eyebrow">Next steps by owner</div>
          <Button variant="ghost" size="sm" onClick={() => goTo("todos")}>Open todos</Button>
        </div>
        {withNext.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">
            No open next-steps. Expand a project and add a step, or set one when editing.
          </Card>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {[...groups.entries()].map(([owner, list]) => (
              <Card key={owner} className="p-4 gap-2">
                <div className="font-medium text-sm">{owner}</div>
                <div className="divide-y">
                  {list.map((p) => {
                    const d = p.nextDue ? formatDueDate(p.nextDue) : null;
                    const phone = p.assignee ? personByName(p.assignee)?.phone : null;
                    return (
                      <div key={p.id} className="flex items-center gap-2 py-2">
                        <button onClick={() => completeNext(p)} className="size-5 rounded-full border grid place-items-center shrink-0 hover:border-forest" title="Mark done">
                          <Check className="size-3 opacity-0" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm truncate">{p.nextStep}</div>
                          <div className="text-[11px] text-muted-foreground truncate">{p.name}</div>
                        </div>
                        {d && <span className={cn("text-xs font-mono shrink-0", d.status === "overdue" ? "text-destructive" : d.status === "today" ? "text-copper" : "text-muted-foreground")}>{d.text}</span>}
                        {phone && (
                          <Button variant="ghost" size="icon" className="size-7 shrink-0"
                            onClick={() => whatsappTo(p.assignee, `Hi ${p.assignee}, regarding "${p.name}": ${p.nextStep}${p.nextDue ? `. Expected by ${p.nextDue}` : ""}.`)}>
                            <MessageCircle className="size-4 text-[#25D366]" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
