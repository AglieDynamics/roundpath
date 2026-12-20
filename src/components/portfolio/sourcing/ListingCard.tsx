import type { ReactNode } from "react";
import { Pill } from "@/components/ui/Layout";
import { displayHost } from "@/lib/directory/types";
import { date, integer, money } from "@/lib/format";
import type { ListingView } from "@/lib/portfolio/listing-rules";
import type { Fit } from "@/lib/portfolio/sourcing-score";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { FitBadge, FitBreakdown } from "./FitScore";
import s from "./sourcing.module.css";

export const listingDeckHref = (listingWorkspaceId: string) => `/api/listings/${listingWorkspaceId}/deck`;

/**
 * A startup's listing as investors see it: pitch, facts, sectors, traction and contact, with
 * the fit score when the investor has a thesis. The founder's editor shows the same card.
 */
export function ListingCard({
  listing,
  fit,
  deckHref,
  actions,
  as: Tag = "li",
}: {
  listing: ListingView;
  fit: Fit | null;
  /** Where the deck opens; null shows "Deck attached" without a link (the founder's preview). */
  deckHref: string | null;
  actions?: ReactNode;
  as?: "li" | "article";
}) {
  const facts = [
    COMPANY_STAGE_LABEL[listing.stage],
    listing.country,
    listing.roundSize !== null ? `${money(listing.roundSize, listing.currency)} round` : null,
    listing.teamSize !== null ? `${integer(listing.teamSize)} ${listing.teamSize === 1 ? "person" : "people"}` : null,
  ].filter(Boolean);
  const titleId = `listing-${listing.workspaceId}`;

  return (
    <Tag className={[s.listing, fit ? "" : s.listingNoScore].filter(Boolean).join(" ")} aria-labelledby={titleId}>
      {fit ? <FitBadge score={fit.score} /> : null}
      <div className={s.listingMain}>
        <div className={s.listingHead}>
          <h3 id={titleId}>{listing.name}</h3>
          <p className={s.oneLiner}>{listing.oneLiner}</p>
        </div>
        <p className={`${s.facts} num`}>
          {facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </p>
        {listing.sectors.length > 0 ? (
          <div className={s.tags}>
            {listing.sectors.map((sector) => (
              <Pill key={sector}>{sector}</Pill>
            ))}
          </div>
        ) : null}
        {listing.traction ? (
          <p className={s.traction}>
            <b>Traction:</b> {listing.traction}
          </p>
        ) : null}
        <p className={s.links}>
          {listing.website ? (
            <a href={listing.website} target="_blank" rel="noopener noreferrer">
              {displayHost(listing.website)}
            </a>
          ) : null}
          <a href={`mailto:${listing.contactEmail}`}>{listing.contactEmail}</a>
          {listing.hasDeck ? (
            deckHref ? (
              <a href={deckHref} target="_blank" rel="noopener noreferrer">
                Open deck
              </a>
            ) : (
              <span>Deck attached</span>
            )
          ) : null}
        </p>
      </div>
      {fit ? <FitBreakdown fit={fit} /> : null}
      {actions || listing.publishedAt ? (
        <div className={s.listingFoot}>
          <span className={s.published}>{listing.publishedAt ? `Listed ${date(listing.publishedAt)}` : "Not published yet"}</span>
          {actions ? <div className={s.actions}>{actions}</div> : null}
        </div>
      ) : null}
    </Tag>
  );
}
