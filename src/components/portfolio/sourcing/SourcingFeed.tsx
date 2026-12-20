"use client";

import { useState, useTransition } from "react";
import {
  addListingToPipelineAction,
  hideListingAction,
  unhideListingAction,
} from "@/app/(app)/w/[slug]/portfolio/sourcing/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import { integer } from "@/lib/format";
import type { SourcingEntry } from "@/lib/portfolio/sourcing";
import { ListingCard, listingDeckHref } from "./ListingCard";
import s from "./sourcing.module.css";

type Busy = { id: string; action: "add" | "hide" | "unhide" } | null;

/**
 * Ranked listings with one-click add to the pipeline and hide; hidden listings sit in a
 * collapsed list where they can be brought back.
 */
export function SourcingFeed({
  slug,
  entries,
  hidden,
  canHide,
  canAdd,
}: {
  slug: string;
  entries: SourcingEntry[];
  hidden: SourcingEntry[];
  /** Members can hide listings; viewers can't. */
  canHide: boolean;
  /** Full Portfolio access and member role. */
  canAdd: boolean;
}) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [, start] = useTransition();
  const dealHref = (id: string) => `/w/${slug}/portfolio/deals/${id}`;

  function run(entry: SourcingEntry, action: NonNullable<Busy>["action"]) {
    const name = entry.listing.name;
    const id = entry.listing.workspaceId;
    setError(null);
    setBusy({ id, action });
    start(async () => {
      const result =
        action === "add"
          ? await addListingToPipelineAction(slug, id)
          : action === "hide"
            ? await hideListingAction(slug, id)
            : await unhideListingAction(slug, id);
      setBusy(null);
      if (!result.ok) {
        setError(`${name}: ${result.error}`);
        return;
      }
      setAnnouncement(
        action === "add" ? `${name} is in your pipeline, in Inbound.` : action === "hide" ? `${name} hidden.` : `${name} is back in your feed.`,
      );
    });
  }

  const isBusy = (entry: SourcingEntry, action: NonNullable<Busy>["action"]) =>
    busy?.id === entry.listing.workspaceId && busy.action === action;

  return (
    <div className={s.stack}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      {entries.length > 0 ? (
        <ol className={s.feed} aria-label="Startups ranked by fit">
          {entries.map((entry) => (
            <ListingCard
              key={entry.listing.workspaceId}
              listing={entry.listing}
              fit={entry.fit}
              deckHref={listingDeckHref(entry.listing.workspaceId)}
              actions={
                <>
                  {canHide ? (
                    <Button
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => run(entry, "hide")}
                      aria-label={`Hide ${entry.listing.name}`}
                    >
                      {isBusy(entry, "hide") ? "Hiding…" : "Hide"}
                    </Button>
                  ) : null}
                  {entry.dealId ? (
                    <ButtonLink href={dealHref(entry.dealId)} variant="secondary">
                      Open deal
                    </ButtonLink>
                  ) : canAdd ? (
                    <Button disabled={busy !== null} onClick={() => run(entry, "add")} aria-label={`Add ${entry.listing.name} to your pipeline`}>
                      {isBusy(entry, "add") ? "Adding…" : "Add to pipeline"}
                    </Button>
                  ) : null}
                </>
              }
            />
          ))}
        </ol>
      ) : null}
      {hidden.length > 0 ? (
        <details className={s.stack}>
          <summary className={s.disclosure}>
            Hidden by your team <span className="num">({integer(hidden.length)})</span>
          </summary>
          <ul className={s.feed} aria-label="Hidden startups">
            {hidden.map((entry) => (
              <ListingCard
                key={entry.listing.workspaceId}
                listing={entry.listing}
                fit={entry.fit}
                deckHref={listingDeckHref(entry.listing.workspaceId)}
                actions={
                  canHide ? (
                    <Button
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() => run(entry, "unhide")}
                      aria-label={`Show ${entry.listing.name} in your feed again`}
                    >
                      {isBusy(entry, "unhide") ? "Restoring…" : "Show again"}
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
