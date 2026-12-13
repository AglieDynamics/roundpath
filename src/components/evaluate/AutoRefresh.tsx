"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import s from "./evaluate.module.css";

const INTERVAL_MS = 15_000;

/**
 * Re-renders the page every 15 seconds while the draft is being written, skipping hidden
 * tabs. The page stops rendering this once the order moves on, which stops the timer.
 */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, INTERVAL_MS);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <p className={s.small} role="status">
      <span className={s.pulse} aria-hidden="true" />
      This page checks for the draft every 15 seconds.
    </p>
  );
}
