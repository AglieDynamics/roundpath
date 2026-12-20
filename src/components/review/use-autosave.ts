"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";

export type SaveStatus = { kind: "idle" } | { kind: "pending" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

const OFFLINE = "We couldn’t reach RoundPath. Your text is still here; we’ll try again when you next edit or leave the field.";

/**
 * Saves a value shortly after the reviewer stops typing, one save at a time; changes made
 * while a save runs are saved right after it. Warns before leaving with unsaved text.
 */
export function useAutosave<T>(save: (value: T) => Promise<ActionResult>, delayMs = 900) {
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queued = useRef<{ value: T } | null>(null);
  const running = useRef(false);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!queued.current || running.current) return;
    running.current = true;
    setStatus({ kind: "saving" });
    startTransition(async () => {
      let result: ActionResult = { ok: true, data: null };
      // Keep saving until nothing new was typed during the last save.
      while (queued.current) {
        const next = queued.current;
        queued.current = null;
        try {
          result = await save(next.value);
        } catch {
          result = { ok: false, error: OFFLINE };
        }
        if (!result.ok) {
          // Keep the unsaved value so the next edit or leaving the field tries again.
          queued.current ??= next;
          break;
        }
      }
      running.current = false;
      setStatus(result.ok ? { kind: "saved" } : { kind: "error", message: result.error });
    });
  }, [save]);

  const schedule = useCallback(
    (value: T) => {
      queued.current = { value };
      setStatus({ kind: "pending" });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delayMs);
    },
    [delayMs, flush],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (queued.current || running.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return { status, schedule, flush };
}

export function saveStatusText(status: SaveStatus): string {
  switch (status.kind) {
    case "pending":
      return "Unsaved changes";
    case "saving":
      return "Saving…";
    case "saved":
      return "Saved";
    case "error":
      return status.message;
    case "idle":
      return "";
  }
}
