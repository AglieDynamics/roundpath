import { Pill, type Tone } from "@/components/ui/Layout";
import { RECOMMENDATION_LABEL } from "@/lib/evaluate/engine";
import { dateTime, fileSize } from "@/lib/format";
import { eligibleAssignees, gateLabel, isRecommendation } from "@/lib/review/console";
import type { ConsoleFile, GateRecord } from "@/lib/review/orders";
import type { Reviewer } from "@/lib/review/roster";
import { gateRole } from "@/lib/review/rules";
import { STAFF_ROLE_LABEL, type GateId } from "@/lib/taxonomy";
import { AssignGate } from "./AssignGate";
import r from "./review.module.css";

function statusOf(gate: GateRecord, open: GateId | null): { label: string; tone: Tone } {
  if (gate.status === "signed") return { label: "Signed", tone: "ok" };
  if (gate.status === "sent_back") return { label: "Sent back", tone: "warn" };
  return gate.gate === open ? { label: "Open", tone: "accent" } : { label: "Waiting", tone: "neutral" };
}

/**
 * The six gates in order: who holds each, when it's due, who signed it and when, with any
 * send-back reason, notes and evidence. Leads get an assign control on unsigned gates.
 */
export function GateTimeline({
  orderId,
  gates,
  open,
  now,
  evidence,
  reviewers,
  hideWorkFor,
}: {
  orderId: string;
  gates: readonly GateRecord[];
  open: GateId | null;
  now: Date;
  evidence: ReadonlyMap<string, ConsoleFile>;
  /** Active reviewers when the viewer is a lead and the order is in review; null hides the controls. */
  reviewers: readonly Reviewer[] | null;
  /** The viewer's own open gate: its notes and evidence are in the work panel instead. */
  hideWorkFor: GateId | null;
}) {
  return (
    <ol className={r.timeline} aria-label="Review gates">
      {gates.map((g) => {
        const status = statusOf(g, open);
        const role = gateRole(g.gate);
        const files = g.evidenceFileIds.flatMap((id) => evidence.get(id) ?? []);
        const showWork = g.gate !== hideWorkFor && (g.notes || files.length > 0 || (g.gate === "G5" && g.recommendation));
        const late = g.status !== "signed" && g.dueAt !== null && g.dueAt < now;
        return (
          <li key={g.gate} className={r.gate} data-status={g.status} data-open={g.gate === open ? "" : undefined}>
            <span className={r.dot} aria-hidden="true">
              {g.gate}
            </span>
            <div className={r.gateBody}>
              <div className={r.gateTitle}>
                <b>{gateLabel(g.gate)}</b>
                <Pill tone={status.tone}>{status.label}</Pill>
              </div>
              <dl className={r.facts}>
                <dt>Reviewer</dt>
                <dd>{g.assigneeName ?? <span className={r.unassigned}>Unassigned</span>}</dd>
                <dt>Role</dt>
                <dd>{STAFF_ROLE_LABEL[role]}</dd>
                {g.status === "signed" ? (
                  <>
                    <dt>Signed</dt>
                    <dd className="num">
                      {g.signerName ?? "Former reviewer"}, {dateTime(g.signedAt)}
                    </dd>
                  </>
                ) : g.dueAt ? (
                  <>
                    <dt>Due</dt>
                    <dd className={`num ${late ? r.overdue : ""}`}>
                      {dateTime(g.dueAt)}
                      {late ? " (late)" : ""}
                    </dd>
                  </>
                ) : null}
                {g.gate === "G5" && isRecommendation(g.verdict) ? (
                  <>
                    <dt>Verdict</dt>
                    <dd>{RECOMMENDATION_LABEL[g.verdict]}</dd>
                  </>
                ) : null}
              </dl>
              {g.status === "sent_back" && g.sentBackReason ? (
                <p className={r.reason}>
                  <b>Sent back:</b> {g.sentBackReason}
                </p>
              ) : null}
              {showWork ? (
                <details className={r.more}>
                  <summary>{g.gate === "G5" ? "Recommendation, notes and evidence" : "Notes and evidence"}</summary>
                  {g.gate === "G5" && g.recommendation ? <p>{g.recommendation}</p> : null}
                  {g.notes ? <p>{g.notes}</p> : null}
                  {files.length > 0 ? (
                    <ul className={r.fileList}>
                      {files.map((f) => (
                        <li key={f.id}>
                          <a href={`/review/files/${f.id}`} target="_blank" rel="noopener">
                            {f.filename}
                          </a>
                          <span className={`${r.sub} num`}>{fileSize(f.sizeBytes)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </details>
              ) : null}
              {reviewers && g.status !== "signed" ? (
                <div className={r.inlineActions}>
                  <AssignGate
                    orderId={orderId}
                    gate={g.gate}
                    gateTitle={gateLabel(g.gate)}
                    roleLabel={STAFF_ROLE_LABEL[role]}
                    options={eligibleAssignees(g.gate, reviewers, gates)}
                    currentId={g.assigneeId}
                  />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
