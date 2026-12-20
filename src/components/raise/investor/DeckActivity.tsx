import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Pill, type Tone } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import { date, dateTime, duration, integer } from "@/lib/format";
import { versionLabel } from "@/lib/raise/decks-rules";
import type { DeckLinkActivity, DeckViewSession } from "@/lib/raise/investor-detail";
import { linkState, type LinkState } from "@/lib/raise/links-rules";
import s from "./investor.module.css";

const STATE: Record<LinkState, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "ok" },
  expired: { label: "Expired", tone: "neutral" },
  revoked: { label: "Revoked", tone: "danger" },
};

const plural = (n: number, word: string) => `${integer(n)} ${word}${n === 1 ? "" : "s"}`;

/** Tracked deck links sent to this investor and how they were read. Links are managed in Decks. */
export function DeckActivity({
  slug,
  links,
  sessions,
  now,
}: {
  slug: string;
  links: DeckLinkActivity[];
  sessions: DeckViewSession[];
  now: Date;
}) {
  if (links.length === 0) {
    return (
      <EmptyState
        title="No deck links yet"
        actions={
          <ButtonLink href={`/w/${slug}/raise/decks`} variant="secondary">
            Send a tracked link
          </ButtonLink>
        }
      >
        Send this investor a tracked link to see when and how they read your deck.
      </EmptyState>
    );
  }
  const deckOf = new Map(links.map((l) => [l.id, `${l.deckLabel} ${versionLabel(l.deckVersion)}`]));
  return (
    <div>
      <ul className={s.links}>
        {links.map((link) => {
          const state = STATE[linkState(link, now)];
          const { stats } = link;
          return (
            <li key={link.id}>
              <span className={s.linkHead}>
                <Link href={`/w/${slug}/raise/decks/links/${link.id}`}>{deckOf.get(link.id)}</Link>
                <Pill tone={state.tone}>{state.label}</Pill>
              </span>
              <span className={s.small}>
                For {link.recipientLabel} · sent {date(link.createdAt)}
              </span>
              <span className={`${s.small} num`}>
                {stats.opens === 0
                  ? "Not opened yet"
                  : `${plural(stats.opens, "view")} · ${duration(stats.totalMs)} reading · last ${dateTime(stats.lastViewedAt)}`}
                {stats.downloads > 0 ? ` · ${plural(stats.downloads, "download")}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      {sessions.length > 0 ? (
        <>
          <h3 className={s.subhead}>Recent views</h3>
          <ul className={s.links}>
            {sessions.map((v) => (
              <li key={v.id}>
                <span className={s.linkHead}>
                  <span>{v.viewerEmail ?? "Viewer without email"}</span>
                  {v.downloaded ? <Pill>Downloaded</Pill> : null}
                </span>
                <span className={`${s.small} num`}>
                  {dateTime(v.startedAt)} · {duration(v.totalMs)} · {plural(v.pagesViewed, "page")} · {deckOf.get(v.linkId)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
