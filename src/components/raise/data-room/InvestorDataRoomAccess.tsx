import Link from "next/link";
import { LinkStatePill } from "@/components/raise/decks/DeckLinks";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { date, integer } from "@/lib/format";
import type { GrantSummary } from "@/lib/raise/data-room";
import { grantState } from "@/lib/raise/data-room-rules";
import { LastAccess, grantHref, grantOptionsSummary } from "./GrantsTable";
import s from "./data-room.module.css";

const plural = (n: number, word: string) => `${integer(n)} ${word}${n === 1 ? "" : "s"}`;

/**
 * Data room access for one investor on the raise board, for their investor page. Load the
 * grants with `listGrants(workspaceId, { raiseInvestorId })`. Access is managed in the data room.
 */
export function InvestorDataRoomAccess({ slug, grants, now }: { slug: string; grants: GrantSummary[]; now: Date }) {
  if (grants.length === 0) {
    return (
      <EmptyState
        title="No data room access yet"
        actions={
          <ButtonLink href={`/w/${slug}/raise/data-room`} variant="secondary">
            Share the data room
          </ButtonLink>
        }
      >
        Share chosen folders with this investor. They confirm their email, and you see every file they open.
      </EmptyState>
    );
  }
  return (
    <ul className={s.grants}>
      {grants.map((grant) => (
        <li key={grant.id}>
          <span className={s.grantHead}>
            <Link href={grantHref(slug, grant.id)}>{grant.recipientEmail}</Link>
            <LinkStatePill state={grantState(grant, now)} />
          </span>
          <span className={s.small}>
            {plural(grant.folderIds.length, "folder")} · {grantOptionsSummary(grant)} · shared {date(grant.createdAt)}
          </span>
          <span className={s.small}>
            {plural(grant.views, "view")} · {plural(grant.downloads, "download")} ·{" "}
            <LastAccess at={grant.lastAccessAt} now={now} label="Last access" />
          </span>
        </li>
      ))}
    </ul>
  );
}
