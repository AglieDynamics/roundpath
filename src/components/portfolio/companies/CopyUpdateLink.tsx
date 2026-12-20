"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import s from "./companies.module.css";

type CopyState = "idle" | "copied" | "failed";

/** Copies a founder update link and says so, for sighted and screen reader users. */
export function CopyUpdateLink({ url, companyName, fallback }: { url: string; companyName: string; fallback: string }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <>
      <Button
        variant="secondary"
        size="small"
        aria-label={state === "copied" ? undefined : `Copy the update link for ${companyName}`}
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        {state === "copied" ? "Copied" : "Copy link"}
      </Button>
      <span role="status" className={state === "failed" ? s.copyError : "visually-hidden"}>
        {state === "copied"
          ? "Link copied"
          : state === "failed"
            ? `Couldn’t copy: the browser blocked the clipboard. ${fallback}`
            : ""}
      </span>
    </>
  );
}
