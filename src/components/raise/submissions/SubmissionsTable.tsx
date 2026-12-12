import { Pill, type Tone } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { DASH, date } from "@/lib/format";
import type { BoardInvestor } from "@/lib/raise/decks";
import { versionLabel } from "@/lib/raise/decks-rules";
import {
  REMINDER_AFTER_DAYS,
  SUBMISSION_CHANNEL_LABEL,
  SUBMISSION_STATUS_LABEL,
  isOverdue,
  type SubmissionStatus,
} from "@/lib/raise/submission-rules";
import type { SubmissionRow } from "@/lib/raise/submissions";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";
import { EditSubmissionButton, type DeckChoice, type InvestorChoice } from "./SubmissionDialogs";
import s from "./submissions.module.css";

const STATUS_TONE: Record<SubmissionStatus, Tone> = {
  submitted: "neutral",
  opened: "accent",
  replied: "ok",
  meeting: "ok",
  passed: "danger",
  no_response: "neutral",
};

function OverduePill() {
  return <Pill tone="warn">No reply in {REMINDER_AFTER_DAYS}+ days</Pill>;
}

/** Every submission with its response; editing controls only when `edit` is given. */
export function SubmissionsTable({
  rows,
  today,
  edit,
}: {
  rows: SubmissionRow[];
  today: string;
  edit?: { slug: string; disabled: boolean; decks: DeckChoice[]; investors: InvestorChoice[] };
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <thead>
          <tr>
            <th scope="col">Submitted to</th>
            <th scope="col">Channel</th>
            <th scope="col">Date</th>
            <th scope="col">Deck</th>
            <th scope="col">Status</th>
            <th scope="col">Response</th>
            <th scope="col">Decision</th>
            {edit ? (
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <div className={s.target}>
                  <b>{row.target}</b>
                  {row.investorName && row.investorName !== row.target ? <span className={s.sub}>{row.investorName}</span> : null}
                  {row.notes ? <span className={s.sub}>{row.notes}</span> : null}
                </div>
              </td>
              <td>{SUBMISSION_CHANNEL_LABEL[row.channel]}</td>
              <td>
                <div className={s.submitted}>
                  <span className="num">{date(row.submittedOn)}</span>
                  {isOverdue(row, today) ? <OverduePill /> : null}
                </div>
              </td>
              <td>
                {row.deckVersion != null ? (
                  <span title={row.deckLabel ?? undefined}>{versionLabel(row.deckVersion)}</span>
                ) : (
                  <span className={s.muted}>{DASH}</span>
                )}
              </td>
              <td>
                <Pill tone={STATUS_TONE[row.status]}>{SUBMISSION_STATUS_LABEL[row.status]}</Pill>
              </td>
              <td className="num">{row.respondedOn ? date(row.respondedOn) : <span className={s.muted}>{DASH}</span>}</td>
              <td>
                {row.decision || row.reason ? (
                  <div className={s.decision}>
                    {row.decision ? <span>{row.decision}</span> : null}
                    {row.reason ? <span className={s.reason}>{row.reason}</span> : null}
                  </div>
                ) : (
                  <span className={s.muted}>{DASH}</span>
                )}
              </td>
              {edit ? (
                <td className={s.actionsCell}>
                  <EditSubmissionButton
                    slug={edit.slug}
                    disabled={edit.disabled}
                    decks={edit.decks}
                    investors={edit.investors}
                    submission={{
                      id: row.id,
                      target: row.target,
                      channel: row.channel,
                      submittedOn: row.submittedOn,
                      deckId: row.deckId,
                      raiseInvestorId: row.raiseInvestorId,
                      status: row.status,
                      respondedOn: row.respondedOn,
                      decision: row.decision,
                      reason: row.reason,
                      notes: row.notes,
                    }}
                  />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Soft-wall preview from the founder's own data: their submissions if they logged any,
 * otherwise the investors on their raise board as targets to track.
 */
export function SubmissionsPreview({
  rows,
  investors,
  today,
}: {
  rows: SubmissionRow[];
  investors: BoardInvestor[];
  today: string;
}) {
  if (rows.length > 0) return <SubmissionsTable rows={rows.slice(0, 8)} today={today} />;
  if (investors.length > 0) {
    return (
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col">Investors you could track submissions to</th>
              <th scope="col">Pipeline stage</th>
              <th scope="col">Submission</th>
            </tr>
          </thead>
          <tbody>
            {investors.slice(0, 8).map((investor) => (
              <tr key={investor.id}>
                <td>{investor.name}</td>
                <td>{RAISE_STAGE_LABEL[investor.stage]}</td>
                <td className={s.muted}>Not logged</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <p className={s.muted}>
      Log every fund portal, accelerator and investor form you submit to. You’ll see reply rates, which ones led to a
      meeting, and get a reminder when one has gone {REMINDER_AFTER_DAYS} days without a reply.
    </p>
  );
}
