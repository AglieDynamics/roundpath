"use client";

import Link from "next/link";
import type { DragEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Layout";
import { money } from "@/lib/format";
import { dueStatus } from "@/lib/raise/due";
import type { BoardCard } from "@/lib/raise/pipeline";
import { suggestsDeckSent } from "@/lib/raise/stage-rules";
import type { RaiseStage } from "@/lib/taxonomy";
import { StageSelect } from "./StageSelect";
import s from "./pipeline.module.css";

export function PipelineCard({
  card,
  href,
  currency,
  today,
  canEdit,
  dragging,
  dropBefore,
  onDragStart,
  onDragEnd,
  onStageChange,
}: {
  card: BoardCard;
  href: string;
  currency: string;
  today: string;
  canEdit: boolean;
  dragging: boolean;
  dropBefore: boolean;
  onDragStart: (e: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onStageChange: (stage: RaiseStage) => void;
}) {
  const due = dueStatus(card.dueDate, today);
  const meta = [card.investorType, card.location].filter(Boolean).join(" · ");
  const amount = card.stage === "committed" && card.amountCommitted !== null ? card.amountCommitted : card.amountTargeted;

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
          {card.name}
        </Link>
        {meta ? <p className={s.cardMeta}>{meta}</p> : null}
      </div>
      {card.matchScore !== null || amount !== null || card.warmIntroPath ? (
        <div className={s.facts}>
          {card.matchScore !== null ? (
            <Pill tone="accent">
              Score <span className="num">{card.matchScore}</span>
            </Pill>
          ) : null}
          {amount !== null ? (
            <Pill tone={card.stage === "committed" ? "ok" : "neutral"}>
              <span className="num">{money(amount, currency)}</span>
            </Pill>
          ) : null}
          {card.warmIntroPath ? <Pill>Warm intro</Pill> : null}
        </div>
      ) : null}
      {card.nextStep || due ? (
        <p className={s.next}>
          {card.nextStep ? <b>{card.nextStep}</b> : null}
          {due ? <span className={due.tone === "overdue" ? s.overdue : undefined}>{due.label}</span> : null}
        </p>
      ) : null}
      {canEdit && suggestsDeckSent(card.stage, card.hasDeckLink) ? (
        <p className={s.suggest}>
          <span>You sent a tracked deck link.</span>
          <Button variant="ghost" onClick={() => onStageChange("deck_sent")} aria-label={`Move ${card.name} to Deck sent`}>
            Move to Deck sent
          </Button>
        </p>
      ) : null}
      {canEdit ? <StageSelect value={card.stage} onChange={onStageChange} label={`Stage for ${card.name}`} /> : null}
    </li>
  );
}
