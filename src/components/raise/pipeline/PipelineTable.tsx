"use client";

import Link from "next/link";
import ui from "@/components/ui/ui.module.css";
import { DASH, money } from "@/lib/format";
import { dueStatus } from "@/lib/raise/due";
import type { BoardCard } from "@/lib/raise/pipeline";
import { RAISE_STAGE_LABEL, RAISE_STAGES, type RaiseStage } from "@/lib/taxonomy";
import { StageSelect } from "./StageSelect";
import s from "./pipeline.module.css";

const stageOrder = (stage: RaiseStage) => RAISE_STAGES.indexOf(stage);

export function PipelineTable({
  cards,
  investorHref,
  currency,
  today,
  canEdit,
  onStageChange,
}: {
  cards: BoardCard[];
  investorHref: (id: string) => string;
  currency: string;
  today: string;
  canEdit: boolean;
  onStageChange: (card: BoardCard, stage: RaiseStage) => void;
}) {
  const rows = [...cards].sort((a, b) => stageOrder(a.stage) - stageOrder(b.stage));
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Investors in this round</caption>
        <thead>
          <tr>
            <th scope="col">Investor</th>
            <th scope="col">Stage</th>
            <th scope="col" className={ui.num}>
              Score
            </th>
            <th scope="col" className={ui.num}>
              Targeted
            </th>
            <th scope="col" className={ui.num}>
              Committed
            </th>
            <th scope="col">Next step</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((card) => {
            const due = dueStatus(card.dueDate, today);
            return (
              <tr key={card.id} data-card-id={card.id}>
                <td>
                  <Link href={investorHref(card.id)} className={s.tableName}>
                    {card.name}
                  </Link>
                  <span className={s.sub}>{[card.investorType, card.location].filter(Boolean).join(" · ") || DASH}</span>
                </td>
                <td className={s.tableStage}>
                  {canEdit ? (
                    <StageSelect value={card.stage} onChange={(stage) => onStageChange(card, stage)} label={`Stage for ${card.name}`} />
                  ) : (
                    RAISE_STAGE_LABEL[card.stage]
                  )}
                </td>
                <td className={ui.num}>{card.matchScore ?? DASH}</td>
                <td className={ui.num}>{money(card.amountTargeted, currency)}</td>
                <td className={ui.num}>{money(card.amountCommitted, currency)}</td>
                <td>
                  {card.nextStep ?? DASH}
                  {due ? <span className={[s.sub, due.tone === "overdue" ? s.overdueText : ""].join(" ")}>{due.label}</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
