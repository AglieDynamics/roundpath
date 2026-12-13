"use client";

import { useId } from "react";
import settings from "@/components/settings/settings.module.css";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import { CopyText } from "./CopyText";
import s from "./api.module.css";

/** A key or signing secret, shown once after it is created or rotated. Nothing can show it again. */
export function SecretReveal({ label, value, note, onDone }: { label: string; value: string; note: string; onDone: () => void }) {
  const id = useId();
  return (
    <div className={s.secret}>
      <Alert tone="warn" title="Copy it now: you won’t see it again">
        {note}
      </Alert>
      <label className={s.secretValue} htmlFor={id}>
        {label}
        <input id={id} readOnly value={value} spellCheck={false} autoComplete="off" onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className={settings.dialogActions}>
        <CopyText text={value} accessibleName={`Copy ${label.toLowerCase()}`} label={`Copy ${label.toLowerCase()}`} />
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
