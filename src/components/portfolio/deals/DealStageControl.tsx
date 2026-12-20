"use client";

import { useOptimistic, useState, useTransition } from "react";
import { moveDealAction } from "@/app/(app)/w/[slug]/portfolio/deals/actions";
import { Alert } from "@/components/ui/States";
import { needsPassReason } from "@/lib/portfolio/deals-rules";
import { DEAL_STAGE_LABEL, type DealStage } from "@/lib/taxonomy";
import { DealStageSelect } from "./DealStageSelect";
import { PassReasonDialog } from "./PassReasonDialog";
import s from "./deals.module.css";

/** Moves the deal to another stage; shows it at once, asks why before Passed, rolls back on failure. */
export function DealStageControl({
  slug,
  dealId,
  companyName,
  stage,
  passReason,
}: {
  slug: string;
  dealId: string;
  companyName: string;
  stage: DealStage;
  passReason: string | null;
}) {
  const [shown, setShown] = useOptimistic(stage);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [askReason, setAskReason] = useState(false);

  function commit(next: DealStage, reason: string | null) {
    setError(null);
    start(async () => {
      setShown(next);
      const r = await moveDealAction(slug, { id: dealId, stage: next, index: null, passReason: reason });
      if (!r.ok) setError(`Couldn’t move to ${DEAL_STAGE_LABEL[next]}. ${r.error}`);
    });
  }

  return (
    <div className={s.stack}>
      <DealStageSelect
        value={shown}
        label={`Stage for ${companyName}`}
        disabled={pending}
        onChange={(next) => (needsPassReason(shown, next) ? setAskReason(true) : commit(next, null))}
      />
      <PassReasonDialog
        companyName={askReason ? companyName : null}
        initialReason={passReason ?? ""}
        onCancel={() => setAskReason(false)}
        onConfirm={(reason) => {
          setAskReason(false);
          commit("passed", reason);
        }}
      />
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
