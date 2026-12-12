"use client";

import { useOptimistic, useState, useTransition } from "react";
import { moveInvestorAction } from "@/app/(app)/w/[slug]/raise/actions";
import { StageSelect } from "@/components/raise/pipeline/StageSelect";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import { suggestsDeckSent } from "@/lib/raise/stage-rules";
import { RAISE_STAGE_LABEL, type RaiseStage } from "@/lib/taxonomy";
import s from "./investor.module.css";

/**
 * Moves the investor to another stage; shows the new stage at once and rolls back on failure.
 * Offers Deck sent when a tracked link exists and the investor hasn't got there yet.
 */
export function StageControl({
  slug,
  investorId,
  name,
  stage,
  hasDeckLink,
}: {
  slug: string;
  investorId: string;
  name: string;
  stage: RaiseStage;
  hasDeckLink: boolean;
}) {
  const [shown, setShown] = useOptimistic(stage);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function move(next: RaiseStage) {
    setError(null);
    start(async () => {
      setShown(next);
      const r = await moveInvestorAction(slug, { id: investorId, stage: next, index: null });
      if (!r.ok) setError(`Couldn’t move to ${RAISE_STAGE_LABEL[next]}. ${r.error}`);
    });
  }

  return (
    <div className={s.formStack}>
      <StageSelect value={shown} label={`Stage for ${name}`} disabled={pending} onChange={move} />
      {suggestsDeckSent(shown, hasDeckLink) ? (
        <p className={s.suggest}>
          <span>You sent this investor a tracked deck link.</span>
          <Button variant="secondary" disabled={pending} onClick={() => move("deck_sent")}>
            Move to Deck sent
          </Button>
        </p>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
