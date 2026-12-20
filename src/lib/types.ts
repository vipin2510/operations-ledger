// Operations Ledger — domain types (UI-facing shapes assembled from the ops.* tables).

export type Status = "pipeline" | "sanctioned" | "completed";
export type Priority = "high" | "normal" | "low";
export type StageStatus = "done" | "in_progress";
export type TaskSource = "manual" | "project" | "meeting";

export interface Stage {
  id: string;
  label: string;
  full: string;
}

export interface Pipeline {
  key: string;
  label: string;
  icon: string;
  examples: string[];
  stages: Stage[];
}

export interface Firm {
  id: string;
  firm: string;
  value: number;
}

export interface Step {
  id: string;
  text: string;
  assignee: string;
  due: string;
  done: boolean;
  doneAt: string | null;
}

export interface ProjectStageState {
  status: StageStatus;
  date: string;
}

export interface Project {
  id: string;
  pipeline: string;
  name: string;
  client: string;
  contact: string;
  status: Status;
  assignee: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  firms: Firm[];
  steps: Step[];
  stages: Record<string, ProjectStageState>;
  /** derived: sum of firm values */
  value: number;
  /** derived: text/due of first open step */
  nextStep: string;
  nextDue: string;
}

export interface Person {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: string;
  note: string;
}

export interface Task {
  id: string;
  title: string;
  assignees: string[];
  priority: Priority;
  order: number;
  due: string;
  status: "open" | "done";
  projectId: string | null;
  pipeline: string | null;
  meetingId: string | null;
  source: TaskSource;
  delayReason: string | null;
  notifiedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Meeting {
  id: string;
  title: string;
  datetime: string;
  location: string;
  attendees: string[];
  agenda: string;
  transcript: string;
  summary: string;
  done: boolean;
  completedAt: string | null;
  processedAt: string | null;
  createdAt: string;
  /** derived: ids of tasks whose meeting_id = this meeting */
  taskIds: string[];
}

export interface Ledger {
  pipelines: Pipeline[];
  projects: Project[];
  people: Person[];
  tasks: Task[];
  meetings: Meeting[];
  targets: Record<string, number>;
}
