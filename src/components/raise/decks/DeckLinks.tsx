import Link from "next/link";
import { Card, Pill, type Tone } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date, dateTime, DASH, duration, fileSize, integer, relativeDays } from "@/lib/format";
import type { DeckLinkSummary, DeckVersion } from "@/lib/raise/decks";
import { versionLabel } from "@/lib/raise/decks-rules";
import { linkState, type LinkState } from "@/lib/raise/links-rules";
import { CopyLinkButton } from "./CopyLinkButton";
import { EditLinkButton, NewLinkButton, type DeckOption, type EditableLink, type InvestorOption } from "./LinkDialogs";
import s from "./decks.module.css";

const STATE_PILL: Record<LinkState, { tone: Tone; label: string }> = {
  active: { tone: "ok", label: "Active" },
  expired: { tone: "warn", label: "Expired" },
  revoked: { tone: "neutral", label: "Revoked" },
};

export function LinkStatePill({ state }: { state: LinkState }) {
  const { tone, label } = STATE_PILL[state];
  return <Pill tone={tone}>{label}</Pill>;
}

type LinkOptions = Pick<DeckLinkSummary, "hasPassword" | "requireEmail" | "allowDownload" | "expiresAt">;

/** "Password · Email required · Download on · Expires 31 Dec 2026" */
export function linkOptionsSummary(link: LinkOptions): string {
  return [
    link.hasPassword ? "Password" : null,
    link.requireEmail ? "Email required" : "No email asked",
    link.allowDownload ? "Download on" : "View only",
    link.expiresAt ? `Expires ${date(link.expiresAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The fields the edit dialog needs, and nothing else, for the client payload. */
export function editableLink(link: EditableLink): EditableLink {
  const { id, recipientLabel, hasPassword, requireEmail, allowDownload, expiresAt } = link;
  return { id, recipientLabel, hasPassword, requireEmail, allowDownload, expiresAt };
}

function linkDetailHref(workspaceSlug: string, linkId: string): string {
  return `/w/${workspaceSlug}/raise/decks/links/${linkId}`;
}

/** One deck version: file facts, open and share actions, and its tracked links. */
export function DeckVersionCard({
  slug,
  deck,
  latest,
  links,
  deckOptions,
  investors,
  canEdit,
  now,
}: {
  slug: string;
  deck: DeckVersion;
  latest: boolean;
  links: DeckLinkSummary[];
  deckOptions: DeckOption[];
  investors: InvestorOption[];
  canEdit: boolean;
  now: Date;
}) {
  return (
    <Card className={s.version}>
      <div className={s.versionHead}>
        <div>
          <div className={s.versionTitle}>
            <h2>{deck.label}</h2>
            <Pill tone="accent">{versionLabel(deck.version)}</Pill>
            {latest ? <Pill>Latest</Pill> : null}
          </div>
          <p className={`${s.meta} num`}>
            {deck.pageCount ? `${integer(deck.pageCount)} ${deck.pageCount === 1 ? "page" : "pages"} · ` : ""}
            {fileSize(deck.sizeBytes)} · Uploaded {date(deck.createdAt)}
          </p>
        </div>
        <div className={ui.actions}>
          {/* A plain link: the file route is audited, so it must never be prefetched. */}
          <a className={`${ui.btn} ${ui.secondary}`} href={`/api/files/${deck.fileId}`} target="_blank" rel="noopener">
            Open PDF
          </a>
          <NewLinkButton
            slug={slug}
            decks={deckOptions}
            investors={investors}
            defaultDeckId={deck.id}
            disabled={!canEdit}
            variant={latest ? "primary" : "secondary"}
          />
        </div>
      </div>
      {links.length > 0 ? (
        <LinksTable slug={slug} links={links} canEdit={canEdit} now={now} />
      ) : (
        <p className={s.noLinks}>
          No links for this version yet. Create one per investor to see who opens it and which pages they read.
        </p>
      )}
    </Card>
  );
}

function LinksTable({
  slug,
  links,
  canEdit,
  now,
}: {
  slug: string;
  links: DeckLinkSummary[];
  canEdit: boolean;
  now: Date;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <thead>
          <tr>
            <th scope="col">Recipient</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">
              Opens
            </th>
            <th scope="col" className="num">
              Time spent
            </th>
            <th scope="col">Last viewed</th>
            <th scope="col" className="num">
              Downloads
            </th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {links.map((link) => {
            const state = linkState(link, now);
            return (
              <tr key={link.id}>
                <td>
                  <div className={s.recipient}>
                    <Link href={linkDetailHref(slug, link.id)}>{link.recipientLabel}</Link>
                    <span className={s.options}>{linkOptionsSummary(link)}</span>
                  </div>
                </td>
                <td>
                  <LinkStatePill state={state} />
                </td>
                <td className="num">{integer(link.stats.opens)}</td>
                <td className="num">{link.stats.opens > 0 ? duration(link.stats.totalMs) : DASH}</td>
                <td>
                  {link.stats.lastViewedAt ? (
                    <time dateTime={link.stats.lastViewedAt.toISOString()} title={dateTime(link.stats.lastViewedAt)}>
                      {relativeDays(link.stats.lastViewedAt, now)}
                    </time>
                  ) : (
                    <span className={s.muted}>Not opened yet</span>
                  )}
                </td>
                <td className="num">{integer(link.stats.downloads)}</td>
                <td>
                  <div className={s.rowActions}>
                    {state === "active" ? (
                      <CopyLinkButton url={link.url} variant="ghost" accessibleName={`Copy link for ${link.recipientLabel}`} />
                    ) : null}
                    {state !== "revoked" ? <EditLinkButton slug={slug} link={editableLink(link)} disabled={!canEdit} /> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
