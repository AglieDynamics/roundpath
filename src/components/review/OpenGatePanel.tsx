import { dateTime, fileSize } from "@/lib/format";
import { gateLabel, isRecommendation } from "@/lib/review/console";
import type { ConsoleFile, GateRecord } from "@/lib/review/orders";
import { GATE_CHECKLIST } from "@/lib/review/rules";
import type { GateId } from "@/lib/taxonomy";
import { EvidenceUpload } from "./EvidenceUpload";
import { GateChecklist } from "./GateChecklist";
import { GateDecision } from "./GateDecision";
import { NotesEditor } from "./NotesEditor";
import { OverrideForm, type OverrideDimension } from "./OverrideForm";
import { RecommendationEditor } from "./RecommendationEditor";
import r from "./review.module.css";

const gate = (id: GateId) => ({ id, label: gateLabel(id) });

/** The work on the reviewer's own open gate: checks, notes, evidence, score changes and the decision. */
export function OpenGatePanel({
  orderId,
  row,
  evidence,
  blocker,
  next,
  targets,
  dimensions,
  aiCall,
  now,
  customer,
}: {
  orderId: string;
  row: GateRecord;
  evidence: readonly ConsoleFile[];
  blocker: string | null;
  next: GateId | null;
  targets: readonly GateId[];
  /** The draft's sub-scores, or null when the draft has no detail to override. */
  dimensions: readonly OverrideDimension[] | null;
  /** G5: what the AI draft recommends, for reference. */
  aiCall: string | null;
  now: Date;
  /** Who the review is for, for what the reviewer is told they see. */
  customer: "founder" | "investor";
}) {
  const late = row.dueAt !== null && row.dueAt < now;
  return (
    <section className={r.panel} aria-labelledby="gate-work-title">
      <div className={r.panelHead}>
        <h2 id="gate-work-title">Your gate: {gateLabel(row.gate)}</h2>
        {row.dueAt ? (
          <span className={`${r.small} num ${late ? r.overdue : ""}`}>
            {late ? "Was due" : "Due"} {dateTime(row.dueAt)}
          </span>
        ) : null}
      </div>
      <div className={r.panelBody}>
        {row.status === "sent_back" && row.sentBackReason ? (
          <p className={r.reason}>
            <b>Sent back to you:</b> {row.sentBackReason}
          </p>
        ) : null}
        <GateChecklist orderId={orderId} gate={row.gate} items={GATE_CHECKLIST[row.gate]} initial={row.checklist} />
        {row.gate === "G5" ? (
          <RecommendationEditor
            orderId={orderId}
            initial={{ recommendation: row.recommendation ?? "", verdict: isRecommendation(row.verdict) ? row.verdict : null }}
            aiCall={aiCall}
          />
        ) : null}
        <NotesEditor orderId={orderId} gate={row.gate} initial={row.notes ?? ""} customer={customer} />
        <div className={r.block}>
          <h3>Evidence</h3>
          {evidence.length > 0 ? (
            <ul className={r.fileList}>
              {evidence.map((f) => (
                <li key={f.id}>
                  <a href={`/review/files/${f.id}`} target="_blank" rel="noopener">
                    {f.filename}
                  </a>
                  <span className={`${r.sub} num`}>{fileSize(f.sizeBytes)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={r.small}>No working files yet: the claim table, the annotated model or your adjustments.</p>
          )}
          <EvidenceUpload orderId={orderId} gate={row.gate} customer={customer} />
        </div>
        {dimensions ? (
          <div className={r.block}>
            <h3>Change a score</h3>
            <OverrideForm orderId={orderId} gate={row.gate} dimensions={dimensions} />
          </div>
        ) : null}
        <GateDecision
          orderId={orderId}
          gate={gate(row.gate)}
          next={next ? gate(next) : null}
          blocker={blocker}
          targets={targets.map(gate)}
          customer={customer}
        />
      </div>
    </section>
  );
}
