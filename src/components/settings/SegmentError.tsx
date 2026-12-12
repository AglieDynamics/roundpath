"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

/** Fallback for a settings or account page that failed to load. */
export function SegmentError({ error, retry, title }: { error: unknown; retry: () => void; title: string }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <div role="alert">
      <EmptyState
        title={title}
        actions={
          <Button variant="secondary" onClick={retry}>
            Try again
          </Button>
        }
      >
        This is usually a brief connection problem. Try again in a moment.
        {digest ? ` Reference: ${digest}.` : null}
      </EmptyState>
    </div>
  );
}
