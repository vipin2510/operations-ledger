"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { LayoutGrid, Target, ListTodo, CalendarDays, Users, Plus, Mic, Database } from "lucide-react";
import type { Ledger, Pipeline } from "@/lib/types";
import { LedgerCtx, type TaskPrefill, type UICtx } from "./ledger-context";
import { PipelineIcon } from "./pipeline-icon";
import { cn } from "@/lib/utils";
import { waLink } from "@/lib/helpers";
import { Button } from "@/components/ui/button";

import { DashboardView } from "./views/dashboard";
import { MatrixView } from "./views/matrix";
import { TargetsView } from "./views/targets";
import { TodosView } from "./views/todos";
import { MeetingsView } from "./views/meetings";
import { PeopleView } from "./views/people";

import { ProjectModal } from "./modals/project-modal";
import { TaskModal } from "./modals/task-modal";
import { MeetingModal, MeetingProcessModal } from "./modals/meeting-modal";
import { PersonModal } from "./modals/person-modal";
import { SectionModal } from "./modals/section-modal";
import { VoiceModal } from "./voice-modal";

type Tab = string;

export function LedgerApp({
  ledger,
  ok,
  error,
}: {
  ledger: Ledger;
  ok: boolean;
  error: string | null;
}) {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [isPending, startTransition] = useTransition();

  // modal state
  const [projectModal, setProjectModal] = useState<{ open: boolean; editId?: string; pipeline?: string }>({ open: false });
  const [taskModal, setTaskModal] = useState<{ open: boolean; editId?: string; prefill?: TaskPrefill }>({ open: false });
  const [meetingModal, setMeetingModal] = useState<{ open: boolean; editId?: string }>({ open: false });
  const [meetingProcess, setMeetingProcess] = useState<{ open: boolean; id?: string }>({ open: false });
  const [personModal, setPersonModal] = useState<{ open: boolean; editId?: string }>({ open: false });
  const [sectionModal, setSectionModal] = useState<{ open: boolean; editKey?: string }>({ open: false });
  const [voiceOpen, setVoiceOpen] = useState(false);

  const pipelines = ledger.pipelines;

  const ctx: UICtx = useMemo(() => {
    const pipelineByKey = (key: string | null | undefined) => pipelines.find((p) => p.key === key);
    const personByName = (name: string) =>
      ledger.people.find((p) => p.name.toLowerCase() === String(name || "").trim().toLowerCase());
    const peopleNames = Array.from(
      new Set([
        ...ledger.people.map((p) => p.name),
        ...ledger.projects.map((p) => p.assignee).filter(Boolean),
        ...ledger.tasks.flatMap((t) => t.assignees),
      ]),
    );
    return {
      ledger,
      pipelineByKey,
      personByName,
      peopleNames,
      openProject: (o) => setProjectModal({ open: true, editId: o?.editId, pipeline: o?.pipeline }),
      openTask: (o) => setTaskModal({ open: true, editId: o?.editId, prefill: o?.prefill }),
      openMeeting: (editId) => setMeetingModal({ open: true, editId }),
      openMeetingProcess: (id) => setMeetingProcess({ open: true, id }),
      openPerson: (editId) => setPersonModal({ open: true, editId }),
      openSection: (editKey) => setSectionModal({ open: true, editKey }),
      openVoice: () => setVoiceOpen(true),
      whatsappTo: (name, msg) => {
        const person = personByName(name);
        if (!person || !person.phone) {
          toast.warning(`No WhatsApp number saved for "${name}". Add it under People.`);
          setTab("people");
          return;
        }
        window.open(waLink(person.phone, msg || ""), "_blank");
      },
      run: (fn, msg) =>
        startTransition(async () => {
          try {
            await fn();
            if (msg) toast.success(msg);
          } catch (e) {
            toast.error((e as Error).message || "Something went wrong.");
          }
        }),
      busy: isPending,
      goTo: setTab,
    };
  }, [ledger, pipelines, isPending]);

  const tabs: { key: string; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: "dashboard", label: "Dashboard", icon: <LayoutGrid className="size-4" />, badge: ledger.projects.length },
    ...pipelines.map((p: Pipeline) => ({
      key: p.key,
      label: p.label,
      icon: <PipelineIcon icon={p.icon} className="size-4" />,
      badge: ledger.projects.filter((x) => x.pipeline === p.key).length,
    })),
    { key: "targets", label: "Targets", icon: <Target className="size-4" /> },
    { key: "todos", label: "Todos", icon: <ListTodo className="size-4" />, badge: ledger.tasks.filter((t) => t.status !== "done").length },
    { key: "meetings", label: "Meetings", icon: <CalendarDays className="size-4" />, badge: ledger.meetings.length },
    { key: "people", label: "People", icon: <Users className="size-4" />, badge: ledger.people.length },
  ];

  return (
    <LedgerCtx.Provider value={ctx}>
      <div className="min-h-full flex flex-col">
        {/* Header */}
        <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-3 flex items-center gap-3">
            <div className="flex items-center gap-2.5 mr-auto">
              <div className="size-8 rounded-md bg-primary/10 text-primary grid place-items-center font-mono font-bold">OL</div>
              <div className="leading-tight">
                <div className="font-semibold tracking-tight">Operations Ledger</div>
                <div className="text-[11px] text-muted-foreground -mt-0.5">A single matrix for every deal</div>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => setVoiceOpen(true)} className="gap-1.5">
              <Mic className="size-4" /> <span className="hidden sm:inline">Voice</span>
            </Button>
            <Button size="sm" onClick={() => setProjectModal({ open: true })} className="gap-1.5">
              <Plus className="size-4" /> <span className="hidden sm:inline">New Project</span>
            </Button>
          </div>
          {/* Tabs */}
          <div className="mx-auto max-w-[1400px] px-2 sm:px-4 overflow-x-auto">
            <div className="flex gap-1 pb-2">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "shrink-0 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                    tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {t.icon}
                  {t.label}
                  {t.badge != null && t.badge > 0 && (
                    <span
                      className={cn(
                        "ml-0.5 rounded-full px-1.5 text-[10px] font-mono",
                        tab === t.key ? "bg-primary-foreground/20" : "bg-muted",
                      )}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              ))}
              <button
                onClick={() => setSectionModal({ open: true })}
                className="shrink-0 inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Plus className="size-3.5" /> Section
              </button>
            </div>
          </div>
        </header>

        {/* Not-configured banner */}
        {!ok && (
          <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 pt-4">
            <div className="rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-sm flex items-start gap-2">
              <Database className="size-4 mt-0.5 text-amber" />
              <div>
                <strong>Database not connected.</strong> {error || "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and run the migrations."}{" "}
                The app is read-only until then.
              </div>
            </div>
          </div>
        )}

        {/* Main */}
        <main className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 py-6 flex-1">
          {tab === "dashboard" && <DashboardView />}
          {tab === "targets" && <TargetsView />}
          {tab === "todos" && <TodosView />}
          {tab === "meetings" && <MeetingsView />}
          {tab === "people" && <PeopleView />}
          {pipelines.some((p) => p.key === tab) && <MatrixView pipelineKey={tab} />}
        </main>
      </div>

      {/* Modals */}
      <ProjectModal
        key={`proj-${projectModal.editId ?? projectModal.pipeline ?? "new"}-${projectModal.open}`}
        state={projectModal}
        onClose={() => setProjectModal({ open: false })}
      />
      <TaskModal
        key={`task-${taskModal.editId ?? "new"}-${taskModal.open}`}
        state={taskModal}
        onClose={() => setTaskModal({ open: false })}
      />
      <MeetingModal
        key={`mtg-${meetingModal.editId ?? "new"}-${meetingModal.open}`}
        state={meetingModal}
        onClose={() => setMeetingModal({ open: false })}
      />
      <MeetingProcessModal
        key={`mtgp-${meetingProcess.id ?? ""}-${meetingProcess.open}`}
        state={meetingProcess}
        onClose={() => setMeetingProcess({ open: false })}
      />
      <PersonModal
        key={`per-${personModal.editId ?? "new"}-${personModal.open}`}
        state={personModal}
        onClose={() => setPersonModal({ open: false })}
      />
      <SectionModal
        key={`sec-${sectionModal.editKey ?? "new"}-${sectionModal.open}`}
        state={sectionModal}
        onClose={() => setSectionModal({ open: false })}
      />
      <VoiceModal open={voiceOpen} onClose={() => setVoiceOpen(false)} />
    </LedgerCtx.Provider>
  );
}
