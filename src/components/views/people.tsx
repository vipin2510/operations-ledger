"use client";

import { Users, Plus, Pencil, Trash2, MessageCircle } from "lucide-react";
import { useLedger } from "../ledger-context";
import { deletePerson } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function PeopleView() {
  const { ledger, openPerson, whatsappTo, run } = useLedger();
  const people = [...ledger.people].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="eyebrow">Directory</div>
          <h2 className="text-xl font-semibold tracking-tight">People</h2>
        </div>
        <Button onClick={() => openPerson()} className="gap-1.5">
          <Plus className="size-4" /> Add Person
        </Button>
      </div>
      <p className="text-sm text-muted-foreground max-w-2xl -mt-2">
        Make a profile once — name + WhatsApp number + role. Then assign work by picking the name
        anywhere, and tap WhatsApp to message them about it.
      </p>

      {people.length === 0 ? (
        <EmptyPeople onAdd={() => openPerson()} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {people.map((p) => {
            const lc = p.name.toLowerCase();
            const openTasks = ledger.tasks.filter(
              (t) => t.status !== "done" && t.assignees.some((a) => a.toLowerCase() === lc),
            ).length;
            const projCount = ledger.projects.filter((pr) => pr.assignee.toLowerCase() === lc).length;
            return (
              <Card key={p.id} className="p-4 gap-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium flex items-center gap-2 flex-wrap">
                      {p.name}
                      {p.role && <Badge variant="secondary" className="font-normal">{p.role}</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {p.phone ? <span className="font-mono">📱 {p.phone}</span> : <span className="italic">No WhatsApp number</span>}
                      {p.email && <> · {p.email}</>}
                    </div>
                    {p.note && <div className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">{p.note}</div>}
                    <div className="text-xs text-muted-foreground mt-2">
                      {openTasks} open task{openTasks === 1 ? "" : "s"} · {projCount} project{projCount === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 mt-3">
                  {p.phone && (
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => whatsappTo(p.name)}>
                      <MessageCircle className="size-4 text-[#25D366]" /> WhatsApp
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="ml-auto" onClick={() => openPerson(p.id)}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (confirm(`Delete profile for "${p.name}"? (tasks already assigned keep the name)`))
                        run(() => deletePerson(p.id), "Profile deleted.");
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EmptyPeople({ onAdd }: { onAdd: () => void }) {
  return (
    <Card className="p-12 items-center text-center">
      <Users className="size-10 text-muted-foreground/50 mx-auto" />
      <h3 className="mt-3 font-medium">No people yet</h3>
      <p className="text-sm text-muted-foreground max-w-sm mx-auto mt-1">
        Add the people you work with once — their WhatsApp number and role — then assign tasks and
        projects to them and message them in one tap.
      </p>
      <Button className="mt-4 gap-1.5" onClick={onAdd}>
        <Plus className="size-4" /> Add Person
      </Button>
    </Card>
  );
}
