"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import s from "./decks.module.css";

type CopyState = "idle" | "copied" | "failed";

/** Copies a tracked link to the clipboard and says so, for sighted and screen reader users. */
export function CopyLinkButton({
  url,
  variant = "secondary",
  label = "Copy link",
  accessibleName,
}: {
  url: string;
  variant?: "primary" | "secondary" | "ghost";
  label?: string;
  /** Names the button in tables where several copy buttons sit side by side. */
  accessibleName?: string;
}) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <>
      <Button
        variant={variant}
        aria-label={state === "copied" ? undefined : accessibleName}
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        {state === "copied" ? "Copied" : label}
      </Button>
      <span role="status" className={state === "failed" ? s.copyError : "visually-hidden"}>
        {state === "copied" ? "Link copied" : state === "failed" ? "Couldn’t copy: the browser blocked the clipboard. The full link is on its details page." : ""}
      </span>
    </>
  );
}
