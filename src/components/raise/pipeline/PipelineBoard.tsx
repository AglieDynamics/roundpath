"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition, type DragEvent, type ReactNode } from "react";
import { moveInvestorAction } from "@/app/(app)/w/[slug]/raise/actions";
import { Button } from "@/components/ui/Button";
import { Alert, EmptyState } from "@/components/ui/States";
import { integer, money } from "@/lib/format";
import { applyBoardMove, columnCards, type BoardMove } from "@/lib/raise/board-order";
import {
  hasFilters,
  matchesFilters,
  MIN_SCORE_OPTIONS,
  NO_FILTERS,
  parsePipelineQuery,
  pipelineQueryString,
  type PipelineFilters,
  type PipelineView,
} from "@/lib/raise/pipeline-filters";
import type { BoardCard } from "@/lib/raise/pipeline";
import { isRaiseStage } from "@/lib/raise/stage-rules";
import { RAISE_STAGE_LABEL, RAISE_STAGES, type RaiseStage } from "@/lib/taxonomy";
import { PipelineCard } from "./PipelineCard";
import { PipelineTable } from "./PipelineTable";
import s from "./pipeline.module.css";

type DropTarget = { stage: RaiseStage; index: number };

const HEAD_TONE: Partial<Record<RaiseStage, string>> = { committed: s.committedHead, passed: s.passedHead };

/**
 * The pipeline: a board of eight columns (drag and drop, or the stage select on each card)
 * and a table view, with filters kept in the URL. Moves show at once and roll back with an
 * inline error if the server refuses them.
 */
export function PipelineBoard({
  slug,
  cards,
  currency,
  today,
  canEdit,
  emptyActions,
}: {
  slug: string;
  cards: BoardCard[];
  currency: string;
  today: string;
  canEdit: boolean;
  /** Shown when the board has no investors yet. */
  emptyActions: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { view, filters } = parsePipelineQuery(searchParams);

  const [board, applyOptimisticMove] = useOptimistic(cards, (current: BoardCard[], next: BoardMove) => applyBoardMove(current, next));
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  // A card moved with its stage select lands in another column; keep keyboard focus on it.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    document.querySelector<HTMLSelectElement>(`[data-card-id="${id}"] select`)?.focus();
  }, [board]);

  const investorHref = (id: string) => `/w/${slug}/raise/investors/${id}`;
  const investorTypes = [...new Set(cards.flatMap((c) => (c.investorType ? [c.investorType] : [])))].sort();
  const visible = board.filter((c) => matchesFilters(c, filters));
  const stages = filters.stage ? [filters.stage] : RAISE_STAGES;

  function setQuery(nextView: PipelineView, nextFilters: PipelineFilters) {
    const qs = pipelineQueryString(nextView, nextFilters);
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }

  function move(card: BoardCard, next: BoardMove) {
    setError(null);
    startTransition(async () => {
      applyOptimisticMove(next);
      const result = await moveInvestorAction(slug, next);
      if (result.ok) {
        setAnnouncement(`${card.name} moved to ${RAISE_STAGE_LABEL[next.stage]}.`);
      } else {
        setError(`${card.name} couldn’t be moved to ${RAISE_STAGE_LABEL[next.stage]}. ${result.error}`);
      }
    });
  }

  function moveWithSelect(card: BoardCard, stage: RaiseStage) {
    refocus.current = card.id;
    move(card, { id: card.id, stage, index: null });
  }

  function onColumnDragOver(e: DragEvent<HTMLElement>, stage: RaiseStage) {
    if (!draggingId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const others = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-card-id]")).filter(
      (el) => el.dataset.cardId !== draggingId,
    );
    const after = others.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    const index = after === -1 ? others.length : after;
    if (drop?.stage !== stage || drop.index !== index) setDrop({ stage, index });
  }

  function onColumnDragLeave(e: DragEvent<HTMLElement>, stage: RaiseStage) {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setDrop((current) => (current?.stage === stage ? null : current));
  }

  function onColumnDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    const card = board.find((c) => c.id === draggingId);
    if (card && drop) {
      // The drop index counts visible cards; the server orders the whole column, filtered or not.
      const others = columnCards(board, drop.stage).filter((c) => c.id !== card.id);
      const before = others.filter((c) => matchesFilters(c, filters))[drop.index];
      const index = before ? others.indexOf(before) : others.length;
      const unchanged = drop.stage === card.stage && columnCards(board, card.stage).indexOf(card) === index;
      if (!unchanged) move(card, { id: card.id, stage: drop.stage, index });
    }
    setDraggingId(null);
    setDrop(null);
  }

  if (cards.length === 0) {
    return (
      <EmptyState title="No investors on your board yet" actions={emptyActions}>
        Add investors from your shortlist, the directory or by name. They start in Target; move them along as the
        conversation moves.
      </EmptyState>
    );
  }

  return (
    <div className={s.formStack}>
      <div className={s.toolbar}>
        <div className={s.segmented} role="group" aria-label="View">
          {(["board", "table"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setQuery(v, filters)}>
              {v === "board" ? "Board" : "Table"}
            </button>
          ))}
        </div>
        <label className={s.filter}>
          Stage
          <select
            value={filters.stage ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setQuery(view, { ...filters, stage: isRaiseStage(v) ? v : null });
            }}
          >
            <option value="">All stages</option>
            {RAISE_STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {RAISE_STAGE_LABEL[stage]}
              </option>
            ))}
          </select>
        </label>
        <label className={s.filter}>
          Investor type
          <select
            value={filters.investorType ?? ""}
            onChange={(e) => setQuery(view, { ...filters, investorType: e.target.value || null })}
          >
            <option value="">All types</option>
            {investorTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className={s.filter}>
          Match score
          <select
            value={filters.minScore ?? ""}
            onChange={(e) => setQuery(view, { ...filters, minScore: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">Any score</option>
            {MIN_SCORE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n} or more
              </option>
            ))}
          </select>
        </label>
        {hasFilters(filters) ? (
          <Button variant="ghost" onClick={() => setQuery(view, NO_FILTERS)}>
            Clear filters
          </Button>
        ) : null}
        <p className={s.resultCount} aria-live="polite">
          Showing <span className="num">{integer(visible.length)}</span> of <span className="num">{integer(board.length)}</span>{" "}
          investors
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {visible.length === 0 ? (
        <EmptyState
          title="No investors match these filters"
          actions={
            <Button variant="secondary" onClick={() => setQuery(view, NO_FILTERS)}>
              Clear filters
            </Button>
          }
        />
      ) : view === "table" ? (
        <PipelineTable
          cards={visible}
          investorHref={investorHref}
          currency={currency}
          today={today}
          canEdit={canEdit}
          onStageChange={moveWithSelect}
        />
      ) : (
        <>
          <nav className={s.chips} aria-label="Jump to a stage">
            {stages.map((stage) => (
              <a key={stage} href={`#stage-${stage}`} className={s.chip}>
                {RAISE_STAGE_LABEL[stage]} <span className="num">{columnCards(visible, stage).length}</span>
              </a>
            ))}
          </nav>
          <div className={s.board}>
            {stages.map((stage) => {
              const column = columnCards(visible, stage);
              const others = column.filter((c) => c.id !== draggingId);
              const dropHere = drop?.stage === stage ? drop.index : null;
              const targeted = column.reduce((sum, c) => sum + (c.amountTargeted ?? 0), 0);
              return (
                <section
                  key={stage}
                  id={`stage-${stage}`}
                  aria-labelledby={`stage-${stage}-title`}
                  className={[s.column, dropHere !== null ? s.columnActive : ""].filter(Boolean).join(" ")}
                  onDragOver={(e) => onColumnDragOver(e, stage)}
                  onDragLeave={(e) => onColumnDragLeave(e, stage)}
                  onDrop={onColumnDrop}
                >
                  <header className={[s.columnHead, HEAD_TONE[stage] ?? ""].filter(Boolean).join(" ")}>
                    <h3 id={`stage-${stage}-title`}>
                      {RAISE_STAGE_LABEL[stage]}
                      <span className="num">
                        {column.length}
                        <span className="visually-hidden"> investors</span>
                      </span>
                    </h3>
                    {targeted > 0 ? <small className="num">{money(targeted, currency)}</small> : null}
                  </header>
                  {column.length === 0 ? (
                    <p className={s.columnEmpty}>{canEdit ? "Drag an investor here or pick this stage on a card" : "No investors"}</p>
                  ) : (
                    <ol className={[s.cardList, dropHere !== null && dropHere >= others.length ? s.dropEnd : ""].filter(Boolean).join(" ")}>
                      {column.map((card) => (
                        <PipelineCard
                          key={card.id}
                          card={card}
                          href={investorHref(card.id)}
                          currency={currency}
                          today={today}
                          canEdit={canEdit}
                          dragging={card.id === draggingId}
                          dropBefore={dropHere !== null && card.id !== draggingId && others.indexOf(card) === dropHere}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", card.name);
                            setDraggingId(card.id);
                          }}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDrop(null);
                          }}
                          onStageChange={(next) => moveWithSelect(card, next)}
                        />
                      ))}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
