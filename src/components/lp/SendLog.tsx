import Link from "next/link";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill, type Tone } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { dateTime } from "@/lib/format";
import type { SendRow } from "@/lib/lp/reports";
import { SEND_STATUS_LABEL, type SendStatus } from "@/lib/lp/rules";

const TONE: Record<SendStatus, Tone> = { queued: "neutral", sent: "ok", failed: "danger" };

/** Who was sent which report, when, and whether the email went out. */
export function SendLog({ slug, rows, showReport, caption }: { slug: string; rows: SendRow[]; showReport: boolean; caption: string }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Sent</th>
            {showReport ? <th scope="col">Report</th> : null}
            <th scope="col">LP</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="num">{dateTime(row.sentAt)}</td>
              {showReport ? (
                <td>
                  <Link href={`/w/${slug}/portfolio/reports/${row.reportId}`}>{row.reportTitle}</Link>
                </td>
              ) : null}
              <td>
                <div className={hs.cellMain}>
                  <Link href={`/w/${slug}/portfolio/lps/${row.lpId}`}>{row.lpName}</Link>
                  <span className={hs.sub}>{row.email}</span>
                </div>
              </td>
              <td>
                <div className={hs.stackCell}>
                  <Pill tone={TONE[row.status]}>{SEND_STATUS_LABEL[row.status]}</Pill>
                  {row.error ? <span className={hs.sub}>{row.error}</span> : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
