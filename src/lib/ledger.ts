import "server-only";
import { supaAdmin, supaConfigured } from "./supabase/admin";
import { firstOpenStep, projectValue } from "./helpers";
import type {
  Ledger, Pipeline, Project, Person, Task, Meeting, Firm, Step, ProjectStageState,
} from "./types";

const EMPTY: Ledger = {
  pipelines: [], projects: [], people: [], tasks: [], meetings: [], targets: {},
};

// Load the whole ledger assembled into UI-facing shapes. Returns an empty
// ledger (and ok:false) if Supabase isn't configured, so the app still renders.
export async function loadLedger(): Promise<{ ledger: Ledger; ok: boolean; error?: string }> {
  if (!supaConfigured()) {
    return { ledger: EMPTY, ok: false, error: "Supabase is not configured on the server." };
  }
  const sb = supaAdmin();
  try {
    const [
      pipelines, stages, projects, firms, steps, projStages, people, tasks, meetings, targets,
    ] = await Promise.all([
      sb.from("pipelines").select("*").order("position"),
      sb.from("pipeline_stages").select("*").order("position"),
      sb.from("projects").select("*"),
      sb.from("project_firms").select("*").order("position"),
      sb.from("project_steps").select("*").order("position"),
      sb.from("project_stages").select("*"),
      sb.from("people").select("*"),
      sb.from("tasks").select("*"),
      sb.from("meetings").select("*"),
      sb.from("targets").select("*"),
    ]);

    const firstErr = [pipelines, stages, projects, firms, steps, projStages, people, tasks, meetings, targets]
      .find((r) => r.error);
    if (firstErr?.error) {
      return { ledger: EMPTY, ok: false, error: firstErr.error.message };
    }

    const stageByPipe = new Map<string, { id: string; label: string; full: string }[]>();
    for (const s of stages.data ?? []) {
      const arr = stageByPipe.get(s.pipeline_key) ?? [];
      arr.push({ id: s.stage_id, label: s.label, full: s.full_label });
      stageByPipe.set(s.pipeline_key, arr);
    }
    const outPipelines: Pipeline[] = (pipelines.data ?? []).map((p) => ({
      key: p.key,
      label: p.label,
      icon: p.icon,
      examples: Array.isArray(p.examples) ? (p.examples as string[]) : [],
      stages: stageByPipe.get(p.key) ?? [],
    }));

    const firmsByProj = groupBy(firms.data ?? [], "project_id");
    const stepsByProj = groupBy(steps.data ?? [], "project_id");
    const stagesByProj = groupBy(projStages.data ?? [], "project_id");

    const outProjects: Project[] = (projects.data ?? []).map((p) => {
      const f: Firm[] = (firmsByProj.get(p.id) ?? []).map((x) => ({
        id: x.id, firm: x.firm ?? "", value: Number(x.value) || 0,
      }));
      const st: Step[] = (stepsByProj.get(p.id) ?? []).map((x) => ({
        id: x.id, text: x.text, assignee: x.assignee ?? "", due: x.due ?? "",
        done: !!x.done, doneAt: x.done_at ?? null,
      }));
      const stageMap: Record<string, ProjectStageState> = {};
      for (const s of stagesByProj.get(p.id) ?? []) {
        stageMap[s.stage_id] = { status: s.status, date: s.date };
      }
      const proj: Project = {
        id: p.id, pipeline: p.pipeline_key, name: p.name, client: p.client ?? "",
        contact: p.contact ?? "", status: p.status, assignee: p.assignee ?? "",
        notes: p.notes ?? "", createdAt: p.created_at, updatedAt: p.updated_at,
        firms: f, steps: st, stages: stageMap,
        value: projectValue(f), nextStep: "", nextDue: "",
      };
      const open = firstOpenStep(proj);
      proj.nextStep = open ? open.text : "";
      proj.nextDue = open ? open.due || "" : "";
      return proj;
    });

    const outPeople: Person[] = (people.data ?? []).map((p) => ({
      id: p.id, name: p.name, phone: p.phone ?? "", email: p.email ?? "",
      role: p.role ?? "", note: p.note ?? "",
    }));

    const outTasks: Task[] = (tasks.data ?? []).map((t) => ({
      id: t.id, title: t.title, assignees: t.assignees ?? [], priority: t.priority,
      order: t.sort_order ?? 0, due: t.due ?? "", status: t.status,
      projectId: t.project_id ?? null, pipeline: t.pipeline_key ?? null,
      meetingId: t.meeting_id ?? null, source: t.source,
      delayReason: t.delay_reason ?? null, notifiedAt: t.notified_at ?? null,
      completedAt: t.completed_at ?? null, createdAt: t.created_at,
    }));

    const taskIdsByMeeting = new Map<string, string[]>();
    for (const t of outTasks) {
      if (t.meetingId) {
        const arr = taskIdsByMeeting.get(t.meetingId) ?? [];
        arr.push(t.id);
        taskIdsByMeeting.set(t.meetingId, arr);
      }
    }
    const outMeetings: Meeting[] = (meetings.data ?? []).map((m) => ({
      id: m.id, title: m.title, datetime: m.datetime ?? "", location: m.location ?? "",
      attendees: m.attendees ?? [], agenda: m.agenda ?? "", transcript: m.transcript ?? "",
      summary: m.summary ?? "", done: !!m.done, completedAt: m.completed_at ?? null,
      processedAt: m.processed_at ?? null, createdAt: m.created_at,
      taskIds: taskIdsByMeeting.get(m.id) ?? [],
    }));

    const outTargets: Record<string, number> = {};
    for (const t of targets.data ?? []) outTargets[t.pipeline_key] = Number(t.amount) || 0;

    return {
      ledger: {
        pipelines: outPipelines, projects: outProjects, people: outPeople,
        tasks: outTasks, meetings: outMeetings, targets: outTargets,
      },
      ok: true,
    };
  } catch (e) {
    return { ledger: EMPTY, ok: false, error: (e as Error).message };
  }
}

function groupBy<T extends Record<string, unknown>>(rows: T[], key: keyof T): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = String(r[key]);
    const arr = m.get(k) ?? [];
    arr.push(r);
    m.set(k, arr);
  }
  return m;
}
