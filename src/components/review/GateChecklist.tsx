"use client";

import { useState, useTransition } from "react";
import { saveChecklistAction } from "@/app/review/orders/[id]/actions";
import type { ChecklistItem } from "@/lib/review/rules";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

/** The open gate's checks, saved as each is ticked. Every one must be ticked to sign. */
export function GateChecklist({
  orderId,
  gate,
  items,
  initial,
}: {
  orderId: string;
  gate: GateId;
  items: readonly ChecklistItem[];
  initial: Readonly<Record<string, boolean>>;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({ ...initial });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const done = items.filter((item) => checked[item.key] === true).length;

  const toggle = (key: string, value: boolean) => {
    setChecked((prev) => ({ ...prev, [key]: value }));
    setError(null);
    start(async () => {
      const result = await saveChecklistAction(orderId, { gate, key, checked: value });
      if (!result.ok) {
        setChecked((prev) => ({ ...prev, [key]: !value }));
        setError(result.error);
      }
    });
  };

  return (
    <fieldset className={`${r.block} ${r.fieldset}`}>
      <legend className={r.blockTitle}>Checks</legend>
      <ul className={r.checklist}>
        {items.map((item) => (
          <li key={item.key}>
            <label>
              <input type="checkbox" checked={checked[item.key] === true} onChange={(e) => toggle(item.key, e.currentTarget.checked)} />
              <span>{item.label}</span>
            </label>
          </li>
        ))}
      </ul>
      <span className={`${r.saveState} ${error ? r.saveError : ""}`} role="status" aria-live="polite">
        {error ?? (pending ? "Saving…" : `${done} of ${items.length} checked`)}
      </span>
    </fieldset>
  );
}
