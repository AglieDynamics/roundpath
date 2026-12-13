import type { ReactNode } from "react";
import { CopyLinkButton } from "@/components/raise/decks/CopyLinkButton";
import { LinkStatePill } from "@/components/raise/decks/DeckLinks";
import { ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Card, Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import { DASH, date, dateTime, integer, relativeDays } from "@/lib/format";
import type { AccessEntry, GrantSummary, Verification } from "@/lib/raise/data-room";
import { grantState } from "@/lib/raise/data-room-rules";
import { AccessLog } from "./AccessLog";
import { ResendInviteButton, RevokeGrantButton } from "./GrantControls";
import { EditGrantButton, type FolderOption } from "./GrantDialogs";
import { editableGrant, grantFolderNames, grantOptionsSummary } from "./GrantsTable";
import s from "./data-room.module.css";

/** One person's access: what they can open, the link, and every confirmation, view and download. */
export function GrantDetailView({
  slug,
  grant,
  folders,
  entries,
  verifications,
  canEdit,
  canManage,
  now,
  notice,
}: {
  slug: string;
  grant: GrantSummary;
  folders: FolderOption[];
  entries: AccessEntry[];
  verifications: Verification[];
  /** Change folders, downloads, expiry or email (full plan, member role). */
  canEdit: boolean;
  /** Revoke and resend (also while read-only). */
  canManage: boolean;
  now: Date;
  /** Shown under the header, e.g. the read-only banner. */
  notice?: ReactNode;
}) {
  const state = grantState(grant, now);
  const folderNames = grantFolderNames(grant, new Map(folders.map((f) => [f.id, f.name])));
  const filesOpened = new Set(entries.map((e) => e.dataRoomFileId)).size;

  return (
    <Stack>
      <PageHeader
        title={grant.recipient}
        description={`Data room access for ${grant.recipientEmail}`}
        actions={
          <>
            <ButtonLink href={`/w/${slug}/raise/data-room`} variant="ghost">
              Data room
            </ButtonLink>
            {state !== "revoked" ? (
              <EditGrantButton slug={slug} grant={editableGrant(grant)} folders={folders} disabled={!canEdit} variant="secondary" />
            ) : null}
            {state === "active" ? <ResendInviteButton slug={slug} grantId={grant.id} disabled={!canManage} /> : null}
            {state !== "revoked" ? (
              <RevokeGrantButton slug={slug} grantId={grant.id} recipient={grant.recipient} disabled={!canManage} />
            ) : null}
          </>
        }
      />
      {notice}

      <Card>
        <Stack tight>
          <div className={s.pills}>
            <LinkStatePill state={state} />
            <span className={s.small}>{grantOptionsSummary(grant)}</span>
          </div>
          <dl className={s.facts}>
            <dt>Folders</dt>
            <dd>{folderNames.length > 0 ? folderNames.join(", ") : <span className={s.muted}>None. Change access to add folders.</span>}</dd>
            <dt>Shared</dt>
            <dd>{date(grant.createdAt)}</dd>
            {grant.revokedAt ? (
              <>
                <dt>Revoked</dt>
                <dd>{dateTime(grant.revokedAt)}</dd>
              </>
            ) : null}
          </dl>
          {state === "active" ? (
            <div className={s.urlRow}>
              <TextField label="Data room link" name="grantUrl" value={grant.url} readOnly />
              <CopyLinkButton url={grant.url} />
            </div>
          ) : (
            <p className={s.muted}>
              {state === "revoked"
                ? "Access is revoked. The link shows that access ended; the history stays here."
                : "Access has expired. Change access to set a later date."}
            </p>
          )}
        </Stack>
      </Card>

      <Kpis
        items={[
          { label: "Views", value: integer(grant.views) },
          { label: "Downloads", value: integer(grant.downloads) },
          { label: "Files opened", value: integer(filesOpened) },
          { label: "Last access", value: grant.lastAccessAt ? relativeDays(grant.lastAccessAt, now) : DASH },
        ]}
      />

      <section className={s.section} aria-labelledby="activity-title">
        <div className={s.sectionHead}>
          <h2 id="activity-title">Activity</h2>
        </div>
        {entries.length === 0 && verifications.length === 0 ? (
          <EmptyState title="Not opened yet">
            You’ll see here when {grant.recipient} confirms their email and each file they view or download. The first
            open also emails the workspace owners.
          </EmptyState>
        ) : (
          <AccessLog
            slug={slug}
            entries={entries}
            verifications={{ grantId: grant.id, recipient: grant.recipient, entries: verifications }}
            columns={{ recipient: false, file: true }}
          />
        )}
      </section>
    </Stack>
  );
}
