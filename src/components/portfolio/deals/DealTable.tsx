"use client";

import Link from "next/link";
import ui from "@/components/ui/ui.module.css";
import { DASH, money } from "@/lib/format";
import type { DealCard } from "@/lib/portfolio/deals";
import { DEAL_SOURCE_LABEL } from "@/lib/portfolio/deals-rules";
import { dueStatus } from "@/lib/raise/due";
import { DEAL_STAGE_LABEL, DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import { dealMeta } from "./DealCard";
import { DealStageSelect } from "./DealStageSelect";
import s from "./deals.module.css";

const stageOrder = (stage: DealStage) => DEAL_STAGES.indexOf(stage);

export function DealTable({
  cards,
  dealHref,
  today,
  canEdit,
  onStageChange,
}: {
  cards: DealCard[];
  dealHref: (id: string) => string;
  today: string;
  canEdit: boolean;
  onStageChange: (card: DealCard, stage: DealStage) => void;
}) {
  const rows = [...cards].sort((a, b) => stageOrder(a.stage) - stageOrder(b.stage));
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Deals in your pipeline</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Stage</th>
            <th scope="col" className={ui.num}>
              Fit
            </th>
            <th scope="col" className={ui.num}>
              Round
            </th>
            <th scope="col">Owner</th>
            <th scope="col">Source</th>
            <th scope="col">Next step</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((card) => {
            const due = dueStatus(card.dueDate, today);
            return (
              <tr key={card.id} data-card-id={card.id}>
                <td>
                  <Link href={dealHref(card.id)} className={s.tableName}>
                    {card.companyName}
                  </Link>
                  <span className={s.sub}>{dealMeta(card) || DASH}</span>
                </td>
                <td className={s.tableStage}>
                  {canEdit ? (
                    <DealStageSelect value={card.stage} onChange={(stage) => onStageChange(card, stage)} label={`Stage for ${card.companyName}`} />
                  ) : (
                    DEAL_STAGE_LABEL[card.stage]
                  )}
                </td>
                <td className={ui.num}>{card.fitScore ?? DASH}</td>
                <td className={ui.num}>{money(card.roundSize, card.currency)}</td>
                <td>{card.ownerName ?? DASH}</td>
                <td>{DEAL_SOURCE_LABEL[card.source]}</td>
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
