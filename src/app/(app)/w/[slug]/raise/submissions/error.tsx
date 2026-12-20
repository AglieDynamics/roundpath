"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

export default function SubmissionsError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState
      title="Your submissions didn’t load"
      actions={
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      This is usually a brief connection problem. Your submissions are safe.
    </EmptyState>
  );
}
