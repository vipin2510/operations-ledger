"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { supaAdmin } from "@/lib/supabase/admin";
import { todayISO } from "@/lib/helpers";
import type { Project, Person, Task, Meeting, Pipeline, StageStatus } from "@/lib/types";

const rev = () => revalidatePath("/");
function newId(prefix = "id") {
  return prefix + "_" + randomUUID().replace(/-/g, "").slice(0, 12);
}
const d = (v: string | null | undefined) => (v && v.trim() ? v : null);

/* ───────────────────────── PROJECTS ───────────────────────── */
export async function saveProject(p: Project): Promise<string> {
  const sb = supaAdmin();
  const id = p.id || newId("p");
  const { error } = await sb.from("projects").upsert({
    id, pipeline_key: p.pipeline, name: p.name, client: p.client ?? "",
    contact: p.contact ?? "", status: p.status, assignee: p.assignee ?? "",
    notes: p.notes ?? "", created_at: p.createdAt || todayISO(), updated_at: todayISO(),
  });
  if (error) throw new Error(error.message);

  await sb.from("project_firms").delete().eq("project_id", id);
  if (p.firms.length) {
    await sb.from("project_firms").insert(
      p.firms.map((f, i) => ({ project_id: id, firm: f.firm, value: f.value, position: i })),
    );
  }

  await sb.from("project_steps").delete().eq("project_id", id);
  if (p.steps.length) {
    await sb.from("project_steps").insert(
      p.steps.map((s, i) => ({
        id: s.id || newId("st"), project_id: id, text: s.text, assignee: s.assignee ?? "",
        due: d(s.due), done: s.done, done_at: d(s.doneAt), position: i,
      })),
    );
  }

  await sb.from("project_stages").delete().eq("project_id", id);
  const stageRows = Object.entries(p.stages || {}).map(([sid, v]) => ({
    project_id: id, stage_id: sid, status: v.status, date: v.date || todayISO(),
  }));
  if (stageRows.length) await sb.from("project_stages").insert(stageRows);

  rev();
  return id;
}

export async function deleteProject(id: string): Promise<void> {
  const sb = supaAdmin();
  const { error } = await sb.from("projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
  rev();
}

export async function setStage(
  projectId: string, stageId: string, status: StageStatus | null,
): Promise<void> {
  const sb = supaAdmin();
  if (!status) {
    await sb.from("project_stages").delete().match({ project_id: projectId, stage_id: stageId });
  } else {
    await sb.from("project_stages").upsert({
      project_id: projectId, stage_id: stageId, status, date: todayISO(),
    });
  }
  await sb.from("projects").update({ updated_at: todayISO() }).eq("id", projectId);
  rev();
}

export async function setProjectStatus(id: string, status: Project["status"]): Promise<void> {
  const sb = supaAdmin();
  await sb.from("projects").update({ status, updated_at: todayISO() }).eq("id", id);
  rev();
}

/* ───────────────────────── PEOPLE ───────────────────────── */
export async function savePerson(p: Person): Promise<string> {
  const sb = supaAdmin();
  const id = p.id || newId("pe");
  const { error } = await sb.from("people").upsert({
    id, name: p.name, phone: p.phone ?? "", email: p.email ?? "",
    role: p.role ?? "", note: p.note ?? "",
  });
  if (error) throw new Error(error.message);
  rev();
  return id;
}

export async function deletePerson(id: string): Promise<void> {
  const sb = supaAdmin();
  const { error } = await sb.from("people").delete().eq("id", id);
  if (error) throw new Error(error.message);
  rev();
}

/* ───────────────────────── TASKS ───────────────────────── */
export async function saveTask(t: Task): Promise<string> {
  const sb = supaAdmin();
  const id = t.id || newId("t");
  const { error } = await sb.from("tasks").upsert({
    id, title: t.title, assignees: t.assignees ?? [], priority: t.priority,
    sort_order: t.order ?? 0, due: d(t.due), status: t.status,
    project_id: t.projectId, pipeline_key: t.pipeline, meeting_id: t.meetingId,
    source: t.source, delay_reason: d(t.delayReason), notified_at: d(t.notifiedAt),
    completed_at: d(t.completedAt), created_at: t.createdAt || todayISO(),
  });
  if (error) throw new Error(error.message);
  rev();
  return id;
}

export async function deleteTask(id: string): Promise<void> {
  const sb = supaAdmin();
  const { error } = await sb.from("tasks").delete().eq("id", id);
  if (error) throw new Error(error.message);
  rev();
}

export async function reorderTasks(idsInOrder: string[]): Promise<void> {
  const sb = supaAdmin();
  await Promise.all(
    idsInOrder.map((id, i) => sb.from("tasks").update({ sort_order: i + 1 }).eq("id", id)),
  );
  rev();
}

/* ───────────────────────── MEETINGS ───────────────────────── */
export async function saveMeeting(m: Meeting): Promise<string> {
  const sb = supaAdmin();
  const id = m.id || newId("m");
  const { error } = await sb.from("meetings").upsert({
    id, title: m.title, datetime: m.datetime ?? "", location: m.location ?? "",
    attendees: m.attendees ?? [], agenda: m.agenda ?? "", transcript: m.transcript ?? "",
    summary: m.summary ?? "", done: m.done, completed_at: d(m.completedAt),
    processed_at: d(m.processedAt), created_at: m.createdAt || todayISO(),
  });
  if (error) throw new Error(error.message);
  rev();
  return id;
}

export async function deleteMeeting(id: string): Promise<void> {
  const sb = supaAdmin();
  const { error } = await sb.from("meetings").delete().eq("id", id);
  if (error) throw new Error(error.message);
  rev();
}

/* ───────────────────────── TARGETS ───────────────────────── */
export async function setTarget(pipelineKey: string, amount: number): Promise<void> {
  const sb = supaAdmin();
  const { error } = await sb.from("targets").upsert({ pipeline_key: pipelineKey, amount });
  if (error) throw new Error(error.message);
  rev();
}

/* ───────────────────────── PIPELINES (sections) ───────────────────────── */
export async function savePipeline(p: Pipeline, position?: number): Promise<string> {
  const sb = supaAdmin();
  const { error } = await sb.from("pipelines").upsert({
    key: p.key, label: p.label, icon: p.icon, examples: p.examples ?? [],
    ...(position != null ? { position } : {}),
  });
  if (error) throw new Error(error.message);
  await sb.from("pipeline_stages").delete().eq("pipeline_key", p.key);
  if (p.stages.length) {
    await sb.from("pipeline_stages").insert(
      p.stages.map((s, i) => ({
        pipeline_key: p.key, stage_id: s.id, label: s.label, full_label: s.full, position: i,
      })),
    );
  }
  rev();
  return p.key;
}

export async function deletePipeline(key: string): Promise<void> {
  const sb = supaAdmin();
  const { count } = await sb
    .from("projects").select("id", { count: "exact", head: true }).eq("pipeline_key", key);
  if ((count ?? 0) > 0) throw new Error("Move or remove this section's projects first.");
  const { error } = await sb.from("pipelines").delete().eq("key", key);
  if (error) throw new Error(error.message);
  rev();
}
