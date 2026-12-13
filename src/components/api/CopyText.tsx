"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import s from "./api.module.css";

type CopyState = "idle" | "copied" | "failed";

/**
 * Copies text to the clipboard and says so, for sighted and screen reader users. The
 * accessible name tells several copy buttons on one page apart.
 */
export function CopyText({ text, accessibleName, label = "Copy" }: { text: string; accessibleName: string; label?: string }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <span className={s.copyRow}>
      <Button
        variant="secondary"
        aria-label={state === "copied" ? undefined : accessibleName}
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        {state === "copied" ? "Copied" : label}
      </Button>
      <span role="status" className={state === "failed" ? s.copyFailed : "visually-hidden"}>
        {state === "copied" ? "Copied to the clipboard" : state === "failed" ? "Couldn’t copy. Select the text and copy it instead." : ""}
      </span>
    </span>
  );
}
