"use client";
import { createContext, useContext } from "react";
import type { Ledger, Task, Person, Pipeline } from "@/lib/types";

export interface TaskPrefill extends Partial<Task> {
  meetingId?: string | null;
}

export interface UICtx {
  ledger: Ledger;
  pipelineByKey: (key: string | null | undefined) => Pipeline | undefined;
  personByName: (name: string) => Person | undefined;
  peopleNames: string[];
  openProject: (opts?: { editId?: string; pipeline?: string }) => void;
  openTask: (opts?: { editId?: string; prefill?: TaskPrefill }) => void;
  openMeeting: (editId?: string) => void;
  openMeetingProcess: (id: string) => void;
  openPerson: (editId?: string) => void;
  openSection: (editKey?: string) => void;
  openVoice: () => void;
  whatsappTo: (name: string, msg?: string) => void;
  run: (fn: () => Promise<unknown>, msg?: string) => void;
  busy: boolean;
  goTo: (tab: string) => void;
}

export const LedgerCtx = createContext<UICtx | null>(null);

export function useLedger(): UICtx {
  const c = useContext(LedgerCtx);
  if (!c) throw new Error("useLedger must be used within LedgerApp");
  return c;
}
