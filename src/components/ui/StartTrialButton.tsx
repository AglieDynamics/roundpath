"use client";

import { useState, useTransition } from "react";
import { startTrialAction } from "@/app/(app)/w/[slug]/actions";
import { Button } from "./Button";
import s from "./ui.module.css";

export function StartTrialButton({ slug, label = "Start 14-day trial" }: { slug: string; label?: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className={s.actions}>
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await startTrialAction(slug);
            setError(r.ok ? null : r.error);
          })
        }
      >
        {pending ? "Starting…" : label}
      </Button>
      {error ? (
        <span className={s.error} role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
