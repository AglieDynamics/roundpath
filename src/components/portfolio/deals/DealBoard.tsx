"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition, type DragEvent, type ReactNode } from "react";
import { moveDealAction } from "@/app/(app)/w/[slug]/portfolio/deals/actions";
import { Button } from "@/components/ui/Button";
import { Alert, EmptyState } from "@/components/ui/States";
import { integer } from "@/lib/format";
import type { DealCard as DealCardData } from "@/lib/portfolio/deals";
import {
  applyBoardMove,
  columnCards,
  dealQueryString,
  hasDealFilters,
  matchesDealFilters,
  MIN_SCORE_OPTIONS,
  NO_DEAL_FILTERS,
  parseDealQuery,
  UNASSIGNED,
  type BoardMove,
  type DealFilters,
  type DealView,
} from "@/lib/portfolio/deals-board";
import { isDealStage, isSector, needsPassReason } from "@/lib/portfolio/deals-rules";
import { DEAL_STAGE_LABEL, DEAL_STAGES, SECTORS, type DealStage } from "@/lib/taxonomy";
import { DealCard } from "./DealCard";
import { DealTable } from "./DealTable";
import { PassReasonDialog } from "./PassReasonDialog";
import s from "./deals.module.css";

type DropTarget = { stage: DealStage; index: number };
type Move = BoardMove<DealStage>;
type PendingPass = { card: DealCardData; move: Move; refocus: boolean };

const HEAD_TONE: Partial<Record<DealStage, string>> = { closed: s.closedHead, passed: s.passedHead };

/**
 * The deal pipeline: seven columns (drag and drop, or the stage select on each card) and a
 * table, with filters kept in the URL. Moving to Passed asks why first. Moves show at once
 * and roll back with an inline error if the server refuses them.
 */
export function DealBoard({
  slug,
  cards,
  owners,
  today,
  canEdit,
  emptyActions,
}: {
  slug: string;
  cards: DealCardData[];
  /** Workspace members, for the owner filter. */
  owners: { userId: string; name: string }[];
  today: string;
  canEdit: boolean;
  /** Shown when the pipeline has no deals yet. */
  emptyActions: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { view, filters } = parseDealQuery(searchParams);

  const [board, applyOptimisticMove] = useOptimistic(cards, (current: DealCardData[], next: Move) => applyBoardMove(current, next));
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [pendingPass, setPendingPass] = useState<PendingPass | null>(null);
  // A card moved with its stage select lands in another column; keep keyboard focus on it.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const id = refocus.current;
    if (!id || pendingPass) return;
    refocus.current = null;
    document.querySelector<HTMLSelectElement>(`[data-card-id="${id}"] select`)?.focus();
  }, [board, pendingPass]);

  const dealHref = (id: string) => `/w/${slug}/portfolio/deals/${id}`;
  const visible = board.filter((c) => matchesDealFilters(c, filters));
  const stages = filters.stage ? [filters.stage] : DEAL_STAGES;

  function setQuery(nextView: DealView, nextFilters: DealFilters) {
    const qs = dealQueryString(nextView, nextFilters);
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }

  function commit(card: DealCardData, move: Move, passReason: string | null) {
    setError(null);
    startTransition(async () => {
      applyOptimisticMove(move);
      const result = await moveDealAction(slug, { ...move, passReason });
      if (result.ok) {
        setAnnouncement(`${card.companyName} moved to ${DEAL_STAGE_LABEL[move.stage]}.`);
      } else {
        setError(`${card.companyName} couldn’t be moved to ${DEAL_STAGE_LABEL[move.stage]}. ${result.error}`);
      }
    });
  }

  function move(card: DealCardData, next: Move, fromSelect: boolean) {
    if (needsPassReason(card.stage, next.stage)) {
      setPendingPass({ card, move: next, refocus: fromSelect });
      return;
    }
    if (fromSelect) refocus.current = card.id;
    commit(card, next, null);
  }

  function onColumnDragOver(e: DragEvent<HTMLElement>, stage: DealStage) {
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

  function onColumnDragLeave(e: DragEvent<HTMLElement>, stage: DealStage) {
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
      const before = others.filter((c) => matchesDealFilters(c, filters))[drop.index];
      const index = before ? others.indexOf(before) : others.length;
      const unchanged = drop.stage === card.stage && columnCards(board, card.stage).indexOf(card) === index;
      if (!unchanged) move(card, { id: card.id, stage: drop.stage, index }, false);
    }
    setDraggingId(null);
    setDrop(null);
  }

  const passDialog = (
    <PassReasonDialog
      companyName={pendingPass?.card.companyName ?? null}
      initialReason=""
      onCancel={() => {
        if (pendingPass?.refocus) refocus.current = pendingPass.card.id;
        setPendingPass(null);
      }}
      onConfirm={(reason) => {
        if (!pendingPass) return;
        if (pendingPass.refocus) refocus.current = pendingPass.card.id;
        commit(pendingPass.card, pendingPass.move, reason);
        setPendingPass(null);
      }}
    />
  );

  if (cards.length === 0) {
    return (
      <EmptyState title="No deals in your pipeline yet" actions={emptyActions}>
        Add a company by hand with its deck, or add startups from Sourcing. New deals start in Inbound with a diligence
        checklist ready.
      </EmptyState>
    );
  }

  return (
    <div className={s.stack}>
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
              setQuery(view, { ...filters, stage: isDealStage(v) ? v : null });
            }}
          >
            <option value="">All stages</option>
            {DEAL_STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {DEAL_STAGE_LABEL[stage]}
              </option>
            ))}
          </select>
        </label>
        <label className={s.filter}>
          Sector
          <select
            value={filters.sector ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setQuery(view, { ...filters, sector: isSector(v) ? v : null });
            }}
          >
            <option value="">All sectors</option>
            {SECTORS.map((sector) => (
              <option key={sector} value={sector}>
                {sector}
              </option>
            ))}
          </select>
        </label>
        <label className={s.filter}>
          Owner
          <select value={filters.owner ?? ""} onChange={(e) => setQuery(view, { ...filters, owner: e.target.value || null })}>
            <option value="">Anyone</option>
            <option value={UNASSIGNED}>No owner</option>
            {owners.map((o) => (
              <option key={o.userId} value={o.userId}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className={s.filter}>
          Fit score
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
        {hasDealFilters(filters) ? (
          <Button variant="ghost" onClick={() => setQuery(view, NO_DEAL_FILTERS)}>
            Clear filters
          </Button>
        ) : null}
        <p className={s.resultCount} aria-live="polite">
          Showing <span className="num">{integer(visible.length)}</span> of <span className="num">{integer(board.length)}</span> {board.length === 1 ? "deal" : "deals"}
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      {passDialog}

      {visible.length === 0 ? (
        <EmptyState
          title="No deals match these filters"
          actions={
            <Button variant="secondary" onClick={() => setQuery(view, NO_DEAL_FILTERS)}>
              Clear filters
            </Button>
          }
        />
      ) : view === "table" ? (
        <DealTable
          cards={visible}
          dealHref={dealHref}
          today={today}
          canEdit={canEdit}
          onStageChange={(card, stage) => move(card, { id: card.id, stage, index: null }, true)}
        />
      ) : (
        <>
          <nav className={s.chips} aria-label="Jump to a stage">
            {stages.map((stage) => (
              <a key={stage} href={`#stage-${stage}`} className={s.chip}>
                {DEAL_STAGE_LABEL[stage]} <span className="num">{columnCards(visible, stage).length}</span>
              </a>
            ))}
          </nav>
          <div className={s.board}>
            {stages.map((stage) => {
              const column = columnCards(visible, stage);
              const others = column.filter((c) => c.id !== draggingId);
              const dropHere = drop?.stage === stage ? drop.index : null;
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
                      {DEAL_STAGE_LABEL[stage]}
                      <span className="num">
                        {column.length}
                        <span className="visually-hidden"> deals</span>
                      </span>
                    </h3>
                  </header>
                  {column.length === 0 ? (
                    <p className={s.columnEmpty}>{canEdit ? "Drag a deal here or pick this stage on a card" : "No deals"}</p>
                  ) : (
                    <ol className={[s.cardList, dropHere !== null && dropHere >= others.length ? s.dropEnd : ""].filter(Boolean).join(" ")}>
                      {column.map((card) => (
                        <DealCard
                          key={card.id}
                          card={card}
                          href={dealHref(card.id)}
                          today={today}
                          canEdit={canEdit}
                          dragging={card.id === draggingId}
                          dropBefore={dropHere !== null && card.id !== draggingId && others.indexOf(card) === dropHere}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", card.companyName);
                            setDraggingId(card.id);
                          }}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDrop(null);
                          }}
                          onStageChange={(next) => move(card, { id: card.id, stage: next, index: null }, true)}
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
