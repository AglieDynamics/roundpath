import Link from "next/link";
import { CopyLinkButton } from "@/components/raise/decks/CopyLinkButton";
import { LinkStatePill } from "@/components/raise/decks/DeckLinks";
import ui from "@/components/ui/ui.module.css";
import { date, dateTime, integer, relativeDays } from "@/lib/format";
import type { GrantSummary } from "@/lib/raise/data-room";
import { grantState } from "@/lib/raise/data-room-rules";
import { RevokeGrantButton } from "./GrantControls";
import type { EditableGrant } from "./GrantDialogs";
import s from "./data-room.module.css";

/** "Downloads on · Ends 31 Dec 2026" */
export function grantOptionsSummary(grant: Pick<GrantSummary, "allowDownload" | "expiresAt">): string {
  return [grant.allowDownload ? "Downloads on" : "View only", grant.expiresAt ? `Ends ${date(grant.expiresAt)}` : null]
    .filter(Boolean)
    .join(" · ");
}

/** Folder names a grant covers, in the room's order. */
export function grantFolderNames(grant: Pick<GrantSummary, "folderIds">, folderNames: Map<string, string>): string[] {
  return [...folderNames].filter(([id]) => grant.folderIds.includes(id)).map(([, name]) => name);
}

/** The fields the edit dialog needs, and nothing else, for the client payload. */
export function editableGrant(grant: GrantSummary): EditableGrant {
  const { id, recipient, recipientEmail, folderIds, allowDownload, expiresAt } = grant;
  return { id, recipient, recipientEmail, folderIds, allowDownload, expiresAt };
}

export function grantHref(slug: string, grantId: string): string {
  return `/w/${slug}/raise/data-room/access/${grantId}`;
}

/** When the room was last opened; `label` (e.g. "Last access") prefixes the date, never "Not opened yet". */
export function LastAccess({ at, now, label }: { at: Date | null; now: Date; label?: string }) {
  if (!at) return <span className={s.muted}>Not opened yet</span>;
  return (
    <>
      {label ? `${label} ` : null}
      <time dateTime={at.toISOString()} title={dateTime(at)}>
        {relativeDays(at, now)}
      </time>
    </>
  );
}

/** Everyone the room is shared with: what they can open, when they last did, and one-click revoke. */
export function GrantsTable({
  slug,
  grants,
  folderNames,
  canManage,
  now,
}: {
  slug: string;
  grants: GrantSummary[];
  /** Folder id to name, in the room's order. */
  folderNames: Map<string, string>;
  canManage: boolean;
  now: Date;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <thead>
          <tr>
            <th scope="col">Shared with</th>
            <th scope="col">Folders</th>
            <th scope="col">Status</th>
            <th scope="col">Last access</th>
            <th scope="col" className="num">
              Views
            </th>
            <th scope="col" className="num">
              Downloads
            </th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {grants.map((grant) => {
            const state = grantState(grant, now);
            const names = grantFolderNames(grant, folderNames);
            return (
              <tr key={grant.id}>
                <td>
                  <div className={s.cellText}>
                    <Link href={grantHref(slug, grant.id)}>{grant.recipient}</Link>
                    {grant.investorName ? <span>{grant.recipientEmail}</span> : null}
                    <span>{grantOptionsSummary(grant)}</span>
                  </div>
                </td>
                <td className={s.folderList}>{names.length > 0 ? names.join(", ") : <span className={s.muted}>None</span>}</td>
                <td>
                  <LinkStatePill state={state} />
                </td>
                <td>
                  <LastAccess at={grant.lastAccessAt} now={now} />
                </td>
                <td className="num">{integer(grant.views)}</td>
                <td className="num">{integer(grant.downloads)}</td>
                <td>
                  <div className={s.rowActions}>
                    {state === "active" ? (
                      <CopyLinkButton url={grant.url} variant="ghost" accessibleName={`Copy data room link for ${grant.recipient}`} />
                    ) : null}
                    {state !== "revoked" ? (
                      <RevokeGrantButton slug={slug} grantId={grant.id} recipient={grant.recipient} disabled={!canManage} />
                    ) : null}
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
