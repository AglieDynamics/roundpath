import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import s from "@/components/evaluate/evaluate.module.css";
import { PublicReportFrame, PublicReportSkeleton } from "@/components/evaluate/PublicReportFrame";
import { Pill } from "@/components/ui/Layout";
import { loadReleasedReview } from "@/lib/evaluate/premium-orders";
import { findShareForVerification, verifyShare } from "@/lib/evaluate/shared-reports";
import { AI_SCORECARD_LABEL, EVALUATION_DISCLAIMER } from "@/lib/evaluate/tiers";
import { date, dateTime } from "@/lib/format";

/**
 * Proof that a shared report was not edited: the SHA-256 recorded when it was shared, the same
 * hash computed from the report as stored now, and whether the link was turned off. For a
 * Premium report, who signed each gate and when; for an AI scorecard, that no reviewer checked
 * it. Nothing of the report's content is shown.
 */
async function Verification({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const share = await findShareForVerification(id);
  if (!share) notFound();
  const signed = share.kind === "signed";
  const [review, verification] = await Promise.all([signed ? loadReleasedReview(share.order) : null, verifyShare(share)]);
  const releasedAt = review?.releasedAt ?? share.order.releasedAt;
  if ((signed && !review) || !releasedAt) notFound();
  const { matches, currentHash } = verification;

  return (
    <PublicReportFrame company={share.order.companyName}>
      <header className={s.publicHead}>
        <p className={s.eyebrow}>RoundPath report verification</p>
        <h1 className={s.publicTitle}>
          {share.order.companyName}: {signed ? "Premium evaluation" : "AI scorecard"}
        </h1>
        <div className={s.verifyLine}>
          {matches ? <Pill tone="ok">Matches</Pill> : <Pill tone="danger">Doesn’t match</Pill>}
          <span>
            {matches
              ? signed
                ? "The report is the one the reviewers signed, unchanged since it was shared."
                : "The scorecard is unchanged since it was shared."
              : `The ${signed ? "report" : "scorecard"} as stored now differs from the one that was shared.`}
          </span>
        </div>
        {signed ? null : (
          <div className={s.verifyLine}>
            <Pill tone="accent">{AI_SCORECARD_LABEL}</Pill>
          </div>
        )}
      </header>

      <section className={s.section} aria-labelledby="facts-title">
        <h2 id="facts-title">{signed ? "Report" : "Scorecard"}</h2>
        <dl className={s.facts}>
          <div>
            <dt>Company</dt>
            <dd>{share.order.companyName}</dd>
          </div>
          <div>
            <dt>{signed ? "Released" : "Scored"}</dt>
            <dd className="num">{dateTime(releasedAt)}</dd>
          </div>
          <div>
            <dt>Shared</dt>
            <dd className="num">{dateTime(share.createdAt)}</dd>
          </div>
          <div>
            <dt>Link</dt>
            <dd>{share.revokedAt ? `Turned off on ${date(share.revokedAt)}` : "Live"}</dd>
          </div>
        </dl>
      </section>

      <section className={s.section} aria-labelledby="signatures-title">
        <h2 id="signatures-title">Signatures</h2>
        {review ? (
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
        ) : (
          <p className={s.muted}>None. Claude read the deck and scored it; no RoundPath reviewer checked or signed this scorecard.</p>
        )}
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
            <dt>Computed now from the stored {signed ? "report" : "scorecard"}</dt>
            <dd>
              <code>{currentHash ?? `The ${signed ? "report" : "scorecard"} can’t be read`}</code>
            </dd>
          </div>
        </dl>
        <p className={s.small}>
          {signed
            ? "When the founder shared the report, RoundPath hashed the released report: the scorecard, the claims register, every score override with its reason, the gate signatures and the partner’s recommendation. This page hashes the report as stored now."
            : "When the scorecard was shared, RoundPath hashed it: the scores, the claims register with its citations, the red flags, the questions and the valuation. This page hashes the scorecard as stored now."}{" "}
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
