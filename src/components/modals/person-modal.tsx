"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLedger } from "../ledger-context";
import { savePerson } from "@/app/actions";
import type { Person } from "@/lib/types";

export function PersonModal({ state, onClose }: { state: { open: boolean; editId?: string }; onClose: () => void }) {
  const { ledger, run } = useLedger();
  const existing = state.editId ? ledger.people.find((p) => p.id === state.editId) : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [role, setRole] = useState(existing?.role ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [note, setNote] = useState(existing?.note ?? "");

  function submit() {
    const nm = name.trim();
    if (!nm) {
      toast.warning("Name is required.");
      return;
    }
    const dupe = ledger.people.find(
      (p) => p.name.toLowerCase() === nm.toLowerCase() && p.id !== existing?.id,
    );
    if (dupe) {
      toast.warning(`A person named "${nm}" already exists.`);
      return;
    }
    const person: Person = {
      id: existing?.id ?? "",
      name: nm,
      phone: phone.replace(/[^\d+]/g, ""),
      email: email.trim(),
      role: role.trim(),
      note: note.trim(),
    };
    run(() => savePerson(person), existing ? "Profile saved." : "Person added.");
    onClose();
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="eyebrow">{existing ? "Edit person" : "New person"}</div>
          <DialogTitle>{existing ? "Edit Profile" : "Add Person"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pp_name">Name *</Label>
            <Input id="pp_name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aman ji" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pp_phone">WhatsApp number</Label>
              <Input id="pp_phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className="font-mono" />
              <p className="text-[10px] text-muted-foreground">With country code (91 for India).</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp_role">Role</Label>
              <Input id="pp_role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Printing vendor" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp_email">Email</Label>
            <Input id="pp_email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp_note">Notes</Label>
            <Textarea id="pp_note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="How you know them, what they handle…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{existing ? "Save" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
