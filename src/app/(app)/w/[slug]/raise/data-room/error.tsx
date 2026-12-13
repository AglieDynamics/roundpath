"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

export default function DataRoomError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState
      title="Your data room didn’t load"
      actions={
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      This is usually a brief connection problem. Your files and everyone’s access are unchanged.
    </EmptyState>
  );
}
