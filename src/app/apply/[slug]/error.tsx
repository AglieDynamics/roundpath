"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import s from "@/components/intake/apply/apply.module.css";

export default function ApplyError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className={s.main} role="alert">
      <div className={s.sheet}>
        <EmptyState
          title="The form didn’t load"
          actions={
            <Button variant="secondary" onClick={() => retry()}>
              Try again
            </Button>
          }
        >
          This is usually a brief connection problem. Nothing you typed was sent.
        </EmptyState>
      </div>
    </div>
  );
}
