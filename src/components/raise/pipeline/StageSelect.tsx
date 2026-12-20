"use client";

import { isRaiseStage } from "@/lib/raise/stage-rules";
import { RAISE_STAGE_LABEL, RAISE_STAGES, type RaiseStage } from "@/lib/taxonomy";
import s from "./pipeline.module.css";

/** Native stage picker: the keyboard and touch way to move an investor between columns. */
export function StageSelect({
  value,
  onChange,
  label,
  disabled = false,
  className,
}: {
  value: RaiseStage;
  onChange: (stage: RaiseStage) => void;
  /** Accessible name, e.g. "Stage for Northfield Capital". */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <select
      className={[s.stageSelect, className].filter(Boolean).join(" ")}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => {
        const next = e.target.value;
        if (isRaiseStage(next)) onChange(next);
      }}
    >
      {RAISE_STAGES.map((stage) => (
        <option key={stage} value={stage}>
          {RAISE_STAGE_LABEL[stage]}
        </option>
      ))}
    </select>
  );
}
