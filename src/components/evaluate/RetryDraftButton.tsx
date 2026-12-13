"use client";

import { useState, useTransition } from "react";
import { retryDraftAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";

/** Starts the AI draft again for a failed order. */
export function RetryDraftButton({ slug, orderId }: { slug: string; orderId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await retryDraftAction(slug, orderId);
            if (!result.ok) setError(result.error);
          })
        }
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Starting…" : "Try again"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </>
  );
}
