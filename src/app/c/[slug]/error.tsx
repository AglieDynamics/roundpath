"use client";

import { PublicFrame } from "@/components/lp/PublicFrame";
import s from "@/components/lp/lp.module.css";
import { Button } from "@/components/ui/Button";

export default function OfferLinkError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <PublicFrame manager={null}>
      <h1>This page didn’t load</h1>
      <p className={s.lead}>This is usually a brief connection problem. Your response, if you sent one, is safe.</p>
      <div>
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      </div>
    </PublicFrame>
  );
}
