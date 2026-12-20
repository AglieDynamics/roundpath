import Link from "next/link";
import { Pill, type Tone } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { dateTime } from "@/lib/format";
import type { AccessEntry, Verification } from "@/lib/raise/data-room";
import { ACCESS_ACTION_LABEL, type AccessAction } from "@/lib/raise/data-room-rules";
import { grantHref } from "./GrantsTable";
import s from "./data-room.module.css";

type Activity = AccessAction | "verify";

const ACTIVITY: Record<Activity, { label: string; tone: Tone }> = {
  view: { label: ACCESS_ACTION_LABEL.view, tone: "accent" },
  download: { label: ACCESS_ACTION_LABEL.download, tone: "warn" },
  verify: { label: "Confirmed email", tone: "ok" },
};

export function fileHref(slug: string, dataRoomFileId: string): string {
  return `/w/${slug}/raise/data-room/files/${dataRoomFileId}`;
}

type Row = {
  key: string;
  at: Date;
  activity: Activity;
  email: string;
  file: { id: string; label: string } | null;
  grant: { id: string; recipient: string };
};

type GrantVerifications = { grantId: string; recipient: string; entries: Verification[] };

function verificationRows(v: GrantVerifications): Row[] {
  return v.entries.map((entry, i) => ({
    key: `verify-${i}`,
    at: entry.at,
    activity: "verify",
    email: entry.email,
    file: null,
    grant: { id: v.grantId, recipient: v.recipient },
  }));
}

/**
 * Who opened what and when, newest first: the per-grant and per-file access log. On a grant's
 * page its email confirmations are merged in; the column for the page's own subject is left out.
 */
export function AccessLog({
  slug,
  entries,
  verifications,
  columns,
}: {
  slug: string;
  entries: AccessEntry[];
  /** For one grant's page: when its viewer confirmed their email. */
  verifications?: GrantVerifications;
  columns: { recipient: boolean; file: boolean };
}) {
  const rows: Row[] = [
    ...entries.map((e) => ({
      key: e.id,
      at: e.at,
      activity: e.action,
      email: e.viewerEmail,
      file: { id: e.dataRoomFileId, label: e.fileLabel },
      grant: { id: e.grantId, recipient: e.recipient },
    })),
    ...(verifications ? verificationRows(verifications) : []),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <thead>
          <tr>
            <th scope="col">When</th>
            {columns.recipient ? <th scope="col">Who</th> : null}
            <th scope="col">Verified email</th>
            {columns.file ? <th scope="col">File</th> : null}
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td>
                <time dateTime={row.at.toISOString()} className="num">
                  {dateTime(row.at)}
                </time>
              </td>
              {columns.recipient ? (
                <td>
                  <div className={s.cellText}>
                    <Link href={grantHref(slug, row.grant.id)}>{row.grant.recipient}</Link>
                  </div>
                </td>
              ) : null}
              <td>{row.email}</td>
              {columns.file ? (
                <td>
                  {row.file ? (
                    <div className={s.cellText}>
                      <Link href={fileHref(slug, row.file.id)}>{row.file.label}</Link>
                    </div>
                  ) : (
                    <span className={s.muted}>Data room</span>
                  )}
                </td>
              ) : null}
              <td>
                <Pill tone={ACTIVITY[row.activity].tone}>{ACTIVITY[row.activity].label}</Pill>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
