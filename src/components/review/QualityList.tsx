import Link from "next/link";
import { Pill, type Tone } from "@/components/ui/Layout";
import { DASH, date } from "@/lib/format";
import type { StaffContext } from "@/lib/review/access";
import type { QualitySample } from "@/lib/review/quality";
import type { Reviewer } from "@/lib/review/roster";
import { checkSecondReader, isDisagreement } from "@/lib/review/rules";
import { AssignSecondReader, MarkDiscussedButton, SecondReadForm } from "./QualityForms";
import r from "./review.module.css";

function statusOf(s: QualitySample): { label: string; tone: Tone } {
  if (s.gradeDifference === null) return s.secondPartnerName ? { label: `With ${s.secondPartnerName}`, tone: "accent" } : { label: "Needs a second reader", tone: "warn" };
  if (isDisagreement(s.gradeDifference)) return s.discussedAt ? { label: `Discussed ${date(s.discussedAt)}`, tone: "neutral" } : { label: "Disagreement", tone: "danger" };
  return s.gradeDifference === 0 ? { label: "Agrees", tone: "ok" } : { label: "One grade apart", tone: "neutral" };
}

function apart(n: number): string {
  return n === 0 ? "same grade" : `${n} grade${n === 1 ? "" : "s"} apart`;
}

/** Sampled reports with their second read: assign, record, and mark disagreements discussed. */
export function QualityList({ samples, staff, partners }: { samples: readonly QualitySample[]; staff: StaffContext; partners: readonly Reviewer[] }) {
  return (
    <ul className={r.samples}>
      {samples.map((s) => {
        const status = statusOf(s);
        const done = s.gradeDifference !== null;
        const disagreement = done && isDisagreement(s.gradeDifference ?? 0);
        const eligible = partners.filter((p) => checkSecondReader({ reviewer: { ...p, active: true }, gates: s.gates }).ok);
        // The second reader grades blind: the released grade stays hidden from them until their read is in.
        const readingBlind = !done && s.secondPartnerId === staff.user.id;
        return (
          <li key={s.orderId} className={r.sample} data-disagreement={disagreement && !s.discussedAt ? "" : undefined}>
            <div className={r.sampleHead}>
              <span className={r.company}>
                <Link href={`/review/orders/${s.orderId}`}>{s.companyName}</Link>
                <span className={`${r.sub} num`}>
                  Released {date(s.releasedAt)}
                  {readingBlind ? "" : ` with grade ${s.releasedGrade ?? DASH}`} · sampled {date(s.sampledAt)}
                </span>
              </span>
              <Pill tone={status.tone}>{status.label}</Pill>
            </div>
            {done ? (
              <>
                <p className={r.small}>
                  Second read by {s.secondPartnerName ?? "a former partner"}
                  {s.completedAt ? ` on ${date(s.completedAt)}` : ""}: {s.secondGrade ? `grade ${s.secondGrade}, ` : ""}
                  {apart(s.gradeDifference ?? 0)}.
                </p>
                {s.notes ? <p>{s.notes}</p> : null}
                {disagreement && !s.discussedAt && staff.isLead ? <MarkDiscussedButton orderId={s.orderId} /> : null}
              </>
            ) : (
              <>
                {staff.isLead ? <AssignSecondReader orderId={s.orderId} partners={eligible} currentId={s.secondPartnerId} /> : null}
                {s.secondPartnerId === staff.user.id ? <SecondReadForm orderId={s.orderId} /> : null}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
