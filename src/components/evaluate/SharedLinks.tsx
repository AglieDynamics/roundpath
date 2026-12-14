import Link from "next/link";
import { Pill } from "@/components/ui/Layout";
import type { ShareSummary } from "@/lib/evaluate/shared-reports";
import { date, dateTime, integer } from "@/lib/format";
import s from "./evaluate.module.css";
import { ShareLinkActions } from "./ShareLinkActions";

export type SharedLinkView = ShareSummary & { url: string };

const views = (n: number) => `${integer(n)} view${n === 1 ? "" : "s"}`;

/** The links made for a released report: who has one, how often it was opened, and its controls. */
export function SharedLinks({ slug, links, canManage }: { slug: string; links: SharedLinkView[]; canManage: boolean }) {
  if (links.length === 0) {
    return <p className={s.muted}>No links yet. Nobody sees the report until you create a link for them.</p>;
  }
  return (
    <ul className={s.list} aria-label="Shared links">
      {links.map((l) => {
        const live = l.revokedAt === null;
        return (
          <li key={l.id}>
            <span className={s.shareHead}>
              <b>{l.recipientLabel}</b>
              <Pill tone={live ? "ok" : "neutral"}>{live ? "Live" : "Turned off"}</Pill>
            </span>
            <span className={`${s.small} num`}>
              Shared {date(l.createdAt)}
              {live ? "" : `, turned off ${date(l.revokedAt)}`} ·{" "}
              {l.views === 0 ? "Not opened yet" : `${views(l.views)}, last ${dateTime(l.lastViewedAt)}`}
            </span>
            <div className={s.shareActions}>
              {canManage ? <ShareLinkActions slug={slug} shareId={l.id} url={l.url} recipient={l.recipientLabel} live={live} /> : null}
              <Link href={`/verify/${l.id}`} className={s.smallLink} target="_blank">
                Verification page
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
