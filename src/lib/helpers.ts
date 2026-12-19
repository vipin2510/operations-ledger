// Pure helpers — safe to import on client or server. Ported from the legacy app.
import type { Pipeline, Project, Step } from "./types";

export const STALE_DAYS = 14;
export const STATUS_LABEL: Record<string, string> = {
  pipeline: "In Pipeline",
  sanctioned: "Sanctioned",
  completed: "Completed",
};
export const PRIO_LABEL: Record<string, string> = { high: "High", normal: "Normal", low: "Low" };

export function todayISO(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

export function isValidISO(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + "T00:00:00").getTime());
}

export function daysSince(dateStr: string): number {
  const d = new Date(dateStr + "T00:00:00");
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((t.getTime() - d.getTime()) / 86400000);
}

export function formatINR(n: number | string | null | undefined): string {
  if (n === "" || n == null) return "—";
  const num = Number(n);
  if (!Number.isFinite(num) || num === 0) return "—";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  if (abs >= 10000000) return sign + "₹" + (abs / 10000000).toFixed(2) + " Cr";
  if (abs >= 100000) return sign + "₹" + (abs / 100000).toFixed(2) + " L";
  if (abs >= 1000) return sign + "₹" + (abs / 1000).toFixed(1) + "K";
  return sign + "₹" + abs;
}

// Indian digit grouping (lakh/thousand): 550000 → "5,50,000".
export function indianGroup(digits: string | number | null | undefined): string {
  const s = String(digits == null ? "" : digits).replace(/\D/g, "");
  if (!s) return "";
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3 : last3;
}

export function parseDigits(s: string | number | null | undefined): number {
  const d = String(s == null ? "" : s).replace(/\D/g, "");
  return d ? Number(d) : 0;
}

export interface DueInfo {
  status: "overdue" | "today" | "soon" | "future";
  text: string;
  diff: number;
  dateLabel: string;
}

export function formatDueDate(dateStr: string): DueInfo | null {
  if (!isValidISO(dateStr)) return null;
  const d = new Date(dateStr + "T00:00:00");
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - t.getTime()) / 86400000);
  const dateLabel = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  let status: DueInfo["status"] = "future";
  let text = dateLabel;
  if (diff < 0) {
    status = "overdue";
    text = `${Math.abs(diff)}d overdue · ${dateLabel}`;
  } else if (diff === 0) {
    status = "today";
    text = "Today";
  } else if (diff === 1) {
    status = "soon";
    text = "Tomorrow";
  } else if (diff <= 3) {
    status = "soon";
    text = `In ${diff}d · ${dateLabel}`;
  } else if (diff <= 7) {
    status = "future";
    text = `In ${diff}d · ${dateLabel}`;
  }
  return { status, text, diff, dateLabel };
}

export function firstOpenStep(p: Project): Step | null {
  return (p.steps || []).find((s) => !s.done) || null;
}

export function projectValue(firms: { value: number }[]): number {
  return (firms || []).reduce((s, f) => s + (Number(f.value) || 0), 0);
}

export interface Health {
  lastDoneIdx: number;
  activeIdx: number;
  missedSet: Set<string>;
  isComplete: boolean;
  idleDays: number | null;
  isStale: boolean;
  activeStage: { id: string; label: string; full: string } | null;
  progressPct: number;
}

export function getHealth(project: Project, pipeline: Pipeline | undefined): Health {
  if (!pipeline) {
    return {
      lastDoneIdx: -1, activeIdx: 0, missedSet: new Set(), isComplete: false,
      idleDays: null, isStale: false, activeStage: null, progressPct: 0,
    };
  }
  const stages = pipeline.stages;
  const st = project.stages || {};
  let lastDoneIdx = -1;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (st[stages[i].id]?.status === "done") { lastDoneIdx = i; break; }
  }
  const missedSet = new Set<string>();
  for (let i = 0; i < lastDoneIdx; i++) {
    if (st[stages[i].id]?.status !== "done") missedSet.add(stages[i].id);
  }
  let activeIdx = stages.findIndex((s) => st[s.id]?.status !== "done");
  if (activeIdx === -1) activeIdx = stages.length;
  const dates = stages.map((s) => st[s.id]?.date).filter((d): d is string => isValidISO(d));
  const lastDate = dates.length ? dates.slice().sort().pop()! : null;
  const idleDays = lastDate ? daysSince(lastDate) : null;
  const completedCount = stages.filter((s) => st[s.id]?.status === "done").length;
  const progressPct = Math.round((completedCount / stages.length) * 100);
  return {
    lastDoneIdx, activeIdx, missedSet,
    isComplete: activeIdx === stages.length,
    idleDays,
    isStale: idleDays !== null && idleDays > STALE_DAYS && activeIdx < stages.length,
    activeStage: stages[activeIdx] || null,
    progressPct,
  };
}

export function waLink(phone: string, msg: string): string {
  const ph = String(phone || "").replace(/[^\d]/g, "");
  return "https://wa.me/" + ph + (msg ? "?text=" + encodeURIComponent(msg) : "");
}
