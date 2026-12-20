"use client";

import { catchError, type ErrorInfo } from "next/error";
import { Button } from "@/components/ui/Button";
import s from "./site.module.css";

/**
 * Error boundary for one list or panel: the rest of the page stays usable and the reader
 * can retry just this part.
 */
function SectionErrorFallback({ title }: { title: string }, { retry }: ErrorInfo) {
  return (
    <div className={s.sectionError} role="alert">
      <b>{title}</b>
      <p>This is usually a brief connection problem. Try again in a moment.</p>
      <Button variant="secondary" onClick={() => retry()}>
        Try again
      </Button>
    </div>
  );
}

export const SectionError = catchError(SectionErrorFallback);
