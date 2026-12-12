"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

export default function HoldingsError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState
      title="This page didn’t load"
      actions={
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      This is usually a brief connection problem. Your holdings and records are safe.
    </EmptyState>
  );
}
