"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import s from "./evaluate.module.css";

type Status = "idle" | "copied" | "blocked";

/** Copies the IC memo as plain text. */
export function CopyMemoButton({ text }: { text: string }) {
  const [status, setStatus] = useState<Status>("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <>
      <Button
        variant="secondary"
        size="small"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => setStatus("copied"),
            () => setStatus("blocked"),
          );
        }}
      >
        Copy memo
      </Button>
      <span className={s.small} role="status">
        {status === "copied" ? "Memo copied." : status === "blocked" ? "Copying is blocked here. Select the memo text instead." : ""}
      </span>
    </>
  );
}
