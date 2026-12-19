"use client";

import { useState } from "react";
import { Target as TargetIcon, Check } from "lucide-react";
import { useLedger } from "../ledger-context";
import { setTarget } from "@/app/actions";
import { formatINR, indianGroup, parseDigits } from "@/lib/helpers";
import { PipelineIcon } from "../pipeline-icon";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function TargetsView() {
  const { ledger, run } = useLedger();
  const rows = ledger.pipelines.map((p) => {
    const list = ledger.projects.filter((x) => x.pipeline === p.key);
    const achieved = list.filter((x) => x.status === "sanctioned" || x.status === "completed").reduce((s, x) => s + x.value, 0);
    const received = list.filter((x) => x.status === "completed").reduce((s, x) => s + x.value, 0);
    const target = ledger.targets[p.key] || 0;
    return { p, achieved, received, target, count: list.length };
  });
  const totals = rows.reduce(
    (a, r) => ({ target: a.target + r.target, achieved: a.achieved + r.achieved, received: a.received + r.received }),
    { target: 0, achieved: 0, received: 0 },
  );

  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow">Money</div>
        <h2 className="text-xl font-semibold tracking-tight">Targets</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Achieved = value of <strong>sanctioned + completed</strong> work. Received = <strong>completed</strong> only.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <TargetCard
            key={r.p.key}
            icon={<PipelineIcon icon={r.p.icon} className="size-4 text-copper" />}
            label={r.p.label}
            sub={`${r.count} project${r.count === 1 ? "" : "s"}`}
            target={r.target}
            achieved={r.achieved}
            received={r.received}
            onSave={(amt) => run(() => setTarget(r.p.key, amt), "Target updated.")}
          />
        ))}
      </div>

      <Card className="p-5">
        <div className="flex items-center gap-2">
          <TargetIcon className="size-4 text-copper" />
          <div className="font-medium">Grand total</div>
        </div>
        <div className="grid grid-cols-3 gap-4 mt-3">
          <Stat label="Target" value={formatINR(totals.target)} />
          <Stat label="Achieved" value={formatINR(totals.achieved)} />
          <Stat label="Received" value={formatINR(totals.received)} />
        </div>
        <Bar value={totals.achieved} target={totals.target} />
      </Card>
    </div>
  );
}

function TargetCard({
  icon, label, sub, target, achieved, received, onSave,
}: {
  icon: React.ReactNode; label: string; sub: string; target: number; achieved: number; received: number;
  onSave: (amt: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(target ? indianGroup(target) : "");
  return (
    <Card className="p-5 gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">{icon}{label}</div>
        <span className="text-xs text-muted-foreground">{sub}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Achieved" value={formatINR(achieved)} />
        <Stat label="Received" value={formatINR(received)} />
      </div>
      <div>
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Target</div>
        {editing ? (
          <div className="flex gap-1.5">
            <Input
              autoFocus
              className="font-mono h-8"
              inputMode="numeric"
              value={val}
              onChange={(e) => setVal(indianGroup(e.target.value))}
              placeholder="e.g. 4,00,00,000"
            />
            <Button size="icon" className="size-8" onClick={() => { onSave(parseDigits(val)); setEditing(false); }}>
              <Check className="size-4" />
            </Button>
          </div>
        ) : (
          <button className="font-mono font-semibold hover:text-copper" onClick={() => setEditing(true)}>
            {formatINR(target)} <span className="text-xs text-muted-foreground font-sans">· edit</span>
          </button>
        )}
      </div>
      <Bar value={achieved} target={target} />
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-mono font-semibold">{value}</div>
    </div>
  );
}

function Bar({ value, target }: { value: number; target: number }) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[11px] text-muted-foreground mt-1 font-mono">
        {target > 0 ? `${pct}% · ${formatINR(value)} of ${formatINR(target)}` : "No target set"}
      </div>
    </div>
  );
}
