"use client";

import { useState, useTransition } from "react";
import { leaveRoomAction } from "@/app/room/[slug]/actions";
import { Button } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";

/** "Not you?": forgets this browser's verification, e.g. on a shared computer. */
export function LeaveRoomButton({ slug }: { slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await leaveRoomAction(slug);
            setError(result.ok ? null : result.error);
          })
        }
      >
        {pending ? "Signing out…" : "Not you?"}
      </Button>
      {error ? (
        <span className={ui.error} role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
