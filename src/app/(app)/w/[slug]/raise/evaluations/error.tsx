"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

/** Evaluation pages failed to load: say so plainly and offer a retry. Details stay in the server logs. */
export default function EvaluationsError({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <EmptyState
      title="Your evaluations didn’t load"
      actions={
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      Your orders and reports are safe. Try again in a moment
      {reference ? (
        <>
          , and if it keeps happening, contact support with reference <span className="num">{reference}</span>
        </>
      ) : null}
      .
    </EmptyState>
  );
}
