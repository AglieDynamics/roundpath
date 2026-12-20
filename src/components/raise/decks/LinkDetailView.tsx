import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Card, Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { DASH, dateTime, duration, integer, relativeDays } from "@/lib/format";
import type { DeckLinkDetail } from "@/lib/raise/decks";
import { versionLabel } from "@/lib/raise/decks-rules";
import { linkState, linkStats, pageTimeline, pagesViewed, sumPageMs } from "@/lib/raise/links-rules";
import { CopyLinkButton } from "./CopyLinkButton";
import { LinkStatePill, editableLink, linkOptionsSummary } from "./DeckLinks";
import { EditLinkButton } from "./LinkDialogs";
import { PageTimeChart } from "./PageTimeChart";
import s from "./decks.module.css";

/** One tracked link: options, totals, time per page across all views, and every viewing session. */
export function LinkDetailView({
  slug,
  link,
  canEdit,
  now,
  notice,
}: {
  slug: string;
  link: DeckLinkDetail;
  canEdit: boolean;
  now: Date;
  /** Shown under the header, e.g. the read-only banner. */
  notice?: ReactNode;
}) {
  const state = linkState(link, now);
  const stats = linkStats(link.views);
  const pages = pageTimeline(sumPageMs(link.views), link.deck.pageCount);
  const deckName = `${versionLabel(link.deck.version)} · ${link.deck.label}`;

  return (
    <Stack>
      <PageHeader
        title={link.recipientLabel}
        description={`Tracked link to ${deckName}`}
        actions={
          <>
            <ButtonLink href={`/w/${slug}/raise/decks`} variant="ghost">
              All decks and links
            </ButtonLink>
            {state !== "revoked" ? (
              <EditLinkButton slug={slug} link={editableLink(link)} disabled={!canEdit} variant="secondary" />
            ) : null}
          </>
        }
      />
      {notice}

      <Card>
        <Stack tight>
          <div className={s.pills}>
            <LinkStatePill state={state} />
            <span className={s.options}>{linkOptionsSummary(link)}</span>
          </div>
          {state === "active" ? (
            <div className={s.urlRow}>
              <TextField label="Link" name="linkUrl" value={link.url} readOnly />
              <CopyLinkButton url={link.url} />
            </div>
          ) : (
            <p className={s.muted}>
              {state === "revoked"
                ? "This link is revoked. Viewers see that it was turned off; its history stays here."
                : "This link has expired. Edit it to set a later date, or create a new link."}
            </p>
          )}
        </Stack>
      </Card>

      <Kpis
        items={[
          { label: "Opens", value: integer(stats.opens) },
          { label: "Time spent", value: stats.opens > 0 ? duration(stats.totalMs) : DASH },
          { label: "Average per open", value: stats.opens > 0 ? duration(stats.totalMs / stats.opens) : DASH },
          { label: "Downloads", value: integer(stats.downloads) },
          { label: "Last viewed", value: stats.lastViewedAt ? relativeDays(stats.lastViewedAt, now) : DASH },
        ]}
      />

      {link.views.length === 0 ? (
        <EmptyState title="Not opened yet">
          You’ll see each viewing session here, with time on every page. The first open also emails the workspace
          owner.
        </EmptyState>
      ) : (
        <div className={s.split}>
          <Card title="Time per page">
            <PageTimeChart pages={pages} caption="All views combined" />
          </Card>
          <Card title="Viewing sessions">
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col">Viewer</th>
                    <th scope="col">Started</th>
                    <th scope="col" className="num">
                      Time
                    </th>
                    <th scope="col" className="num">
                      Pages seen
                    </th>
                    <th scope="col">Downloaded</th>
                  </tr>
                </thead>
                <tbody>
                  {link.views.map((view) => (
                    <tr key={view.id}>
                      <td>{view.viewerEmail ?? <span className={s.muted}>{link.requireEmail ? "Not given" : "Not asked"}</span>}</td>
                      <td>
                        <time dateTime={view.startedAt.toISOString()}>{dateTime(view.startedAt)}</time>
                      </td>
                      <td className="num">{duration(view.totalMs)}</td>
                      <td className="num">
                        {integer(pagesViewed(view.pageMs))}
                        {link.deck.pageCount ? ` / ${integer(link.deck.pageCount)}` : ""}
                      </td>
                      <td>{view.downloaded ? "Yes" : <span className={s.muted}>No</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </Stack>
  );
}
