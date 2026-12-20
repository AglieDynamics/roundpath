"use client";

import Link from "next/link";
import type { DragEvent } from "react";
import { Pill } from "@/components/ui/Layout";
import { money } from "@/lib/format";
import type { DealCard as DealCardData } from "@/lib/portfolio/deals";
import { DEAL_SOURCE_LABEL } from "@/lib/portfolio/deals-rules";
import { dueStatus } from "@/lib/raise/due";
import { COMPANY_STAGE_LABEL, type DealStage } from "@/lib/taxonomy";
import { DealStageSelect } from "./DealStageSelect";
import s from "./deals.module.css";

export function dealMeta(card: Pick<DealCardData, "companyStage" | "country">): string {
  return [card.companyStage ? COMPANY_STAGE_LABEL[card.companyStage] : null, card.country].filter(Boolean).join(" · ");
}

export function DealCard({
  card,
  href,
  today,
  canEdit,
  dragging,
  dropBefore,
  onDragStart,
  onDragEnd,
  onStageChange,
}: {
  card: DealCardData;
  href: string;
  today: string;
  canEdit: boolean;
  dragging: boolean;
  dropBefore: boolean;
  onDragStart: (e: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onStageChange: (stage: DealStage) => void;
}) {
  const due = dueStatus(card.dueDate, today);
  const meta = dealMeta(card);

  return (
    <li
      data-card-id={card.id}
      className={[s.card, dragging ? s.dragging : "", dropBefore ? s.dropBefore : ""].filter(Boolean).join(" ")}
      draggable={canEdit}
      onDragStart={canEdit ? onDragStart : undefined}
      onDragEnd={canEdit ? onDragEnd : undefined}
    >
      <div>
        <Link href={href} className={s.cardName} draggable={false}>
          {card.companyName}
        </Link>
        {meta ? <p className={s.cardMeta}>{meta}</p> : null}
      </div>
      {card.fitScore !== null || card.roundSize !== null || card.source !== "manual" ? (
        <div className={s.facts}>
          {card.fitScore !== null ? (
            <Pill tone="accent">
              Fit <span className="num">{card.fitScore}</span>
            </Pill>
          ) : null}
          {card.roundSize !== null ? (
            <Pill>
              <span className="num">{money(card.roundSize, card.currency)}</span>
            </Pill>
          ) : null}
          {card.source !== "manual" ? <Pill>{DEAL_SOURCE_LABEL[card.source]}</Pill> : null}
        </div>
      ) : null}
      {card.nextStep || due ? (
        <p className={s.next}>
          {card.nextStep ? <b>{card.nextStep}</b> : null}
          {due ? <span className={due.tone === "overdue" ? s.overdue : undefined}>{due.label}</span> : null}
        </p>
      ) : null}
      {card.ownerName ? <p className={s.owner}>Owner: {card.ownerName}</p> : null}
      {canEdit ? <DealStageSelect value={card.stage} onChange={onStageChange} label={`Stage for ${card.companyName}`} /> : null}
    </li>
  );
}
