"use client";

import { isDealStage } from "@/lib/portfolio/deals-rules";
import { DEAL_STAGE_LABEL, DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import s from "./deals.module.css";

/** Native stage picker: the keyboard and touch way to move a deal between columns. */
export function DealStageSelect({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: DealStage;
  onChange: (stage: DealStage) => void;
  /** Accessible name, e.g. "Stage for Acme". */
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      className={s.stageSelect}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => {
        const next = e.target.value;
        if (isDealStage(next)) onChange(next);
      }}
    >
      {DEAL_STAGES.map((stage) => (
        <option key={stage} value={stage}>
          {DEAL_STAGE_LABEL[stage]}
        </option>
      ))}
    </select>
  );
}
