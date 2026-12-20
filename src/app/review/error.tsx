"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

/** A console page failed to load: say so plainly and offer a retry. Details stay in the server logs. */
export default function ReviewError({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <EmptyState
      title="This page didn’t load"
      actions={
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      Nothing you signed or saved is lost. Try again in a moment
      {reference ? (
        <>
          , and if it keeps happening, send the team reference <span className="num">{reference}</span>
        </>
      ) : null}
      .
    </EmptyState>
  );
}
