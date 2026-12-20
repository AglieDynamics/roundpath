"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import s from "./account.module.css";

/** Copies text to the clipboard and says whether it worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <span className={s.actions}>
      <Button
        variant="secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
      >
        {label}
      </Button>
      <span className={`${s.copyNote} ${state === "failed" ? s.copyError : s.copyOk}`} role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn’t copy. Select the text and copy it instead." : ""}
      </span>
    </span>
  );
}
