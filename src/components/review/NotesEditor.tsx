"use client";

import { useCallback, useState } from "react";
import { saveNotesAction } from "@/app/review/orders/[id]/actions";
import { TextAreaField } from "@/components/ui/Field";
import type { GateId } from "@/lib/taxonomy";
import { SaveState } from "./SaveState";
import { useAutosave } from "./use-autosave";

/** Working notes on the open gate, saved as the reviewer types. Kept with the order; the customer never sees them. */
export function NotesEditor({
  orderId,
  gate,
  initial,
  customer,
}: {
  orderId: string;
  gate: GateId;
  initial: string;
  customer: "founder" | "investor";
}) {
  const [notes, setNotes] = useState(initial);
  const save = useCallback((value: string) => saveNotesAction(orderId, { gate, notes: value }), [orderId, gate]);
  const { status, schedule, flush } = useAutosave(save);
  return (
    <div>
      <TextAreaField
        label="Working notes"
        name={`notes-${gate}`}
        value={notes}
        rows={5}
        maxLength={10_000}
        hint={`For the review team. The ${customer} doesn’t see these.`}
        onChange={(e) => {
          setNotes(e.currentTarget.value);
          schedule(e.currentTarget.value);
        }}
        onBlur={flush}
      />
      <SaveState status={status} />
    </div>
  );
}
