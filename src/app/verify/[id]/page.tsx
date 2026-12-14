import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import s from "@/components/evaluate/evaluate.module.css";
import { PublicReportFrame, PublicReportSkeleton } from "@/components/evaluate/PublicReportFrame";
import { Pill } from "@/components/ui/Layout";
import { loadReleasedReview } from "@/lib/evaluate/premium-orders";
import { findShareForVerification, verifyShare } from "@/lib/evaluate/shared-reports";
import { EVALUATION_DISCLAIMER } from "@/lib/evaluate/tiers";
import { date, dateTime } from "@/lib/format";

/**
 * Proof that a shared report was signed and not edited: who signed each gate and when, the
 * SHA-256 recorded when it was shared, the same hash computed from the report as stored now,
 * and whether the founder turned the link off. Nothing of the report's content is shown.
 */
async function Verification({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const share = await findShareForVerification(id);
  if (!share) notFound();
  const [review, verification] = await Promise.all([loadReleasedReview(share.order), verifyShare(share)]);
  if (!review) notFound();
  const { matches, currentHash } = verification;

  return (
    <PublicReportFrame company={share.order.companyName}>
      <header className={s.publicHead}>
        <p className={s.eyebrow}>RoundPath report verification</p>
        <h1 className={s.publicTitle}>{share.order.companyName}: Premium evaluation</h1>
        <div className={s.verifyLine}>
          {matches ? <Pill tone="ok">Matches</Pill> : <Pill tone="danger">Doesn’t match</Pill>}
          <span>
            {matches
              ? "The report is the one the reviewers signed, unchanged since it was shared."
              : "The report as stored now differs from the one that was shared."}
          </span>
        </div>
      </header>

      <section className={s.section} aria-labelledby="facts-title">
        <h2 id="facts-title">Report</h2>
        <dl className={s.facts}>
          <div>
            <dt>Company</dt>
            <dd>{share.order.companyName}</dd>
          </div>
          <div>
            <dt>Released</dt>
            <dd className="num">{dateTime(review.releasedAt)}</dd>
          </div>
          <div>
            <dt>Shared</dt>
            <dd className="num">{dateTime(share.createdAt)}</dd>
          </div>
          <div>
            <dt>Link</dt>
            <dd>{share.revokedAt ? `Turned off by the founder on ${date(share.revokedAt)}` : "Live"}</dd>
          </div>
        </dl>
      </section>

      <section className={s.section} aria-labelledby="signatures-title">
        <h2 id="signatures-title">Signatures</h2>
        <ol className={s.signatures} aria-label="Gate signatures">
          {review.signatures.map((sig) => (
            <li key={sig.gate}>
              <span className={s.gateId}>{sig.gate}</span>
              <span className={s.gateText}>
                <b>{sig.signerName}</b>
                <span className={s.small}>
                  {sig.roleLabel} · {sig.name}
                </span>
              </span>
              <span className={`${s.small} num`}>Signed {dateTime(sig.signedAt)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className={s.section} aria-labelledby="hash-title">
        <h2 id="hash-title">Content hash (SHA-256)</h2>
        <dl className={s.hashes}>
          <div>
            <dt>Recorded when it was shared</dt>
            <dd>
              <code>{share.contentHash}</code>
            </dd>
          </div>
          <div>
            <dt>Computed now from the stored report</dt>
            <dd>
              <code>{currentHash ?? "The report can’t be read"}</code>
            </dd>
          </div>
        </dl>
        <p className={s.small}>
          When the founder shared the report, RoundPath hashed the released report: the scorecard, the claims register, every score
          override with its reason, the gate signatures and the partner’s recommendation. This page hashes the report as stored now.
          Any change, however small, gives a different hash.
        </p>
      </section>

      <p className={s.small}>{EVALUATION_DISCLAIMER}</p>
    </PublicReportFrame>
  );
}

export default function VerificationPage({ params }: PageProps<"/verify/[id]">) {
  return (
    <Suspense fallback={<PublicReportSkeleton label="Loading the verification" />}>
      <Verification params={params} />
    </Suspense>
  );
}
