import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import s from "@/components/evaluate/evaluate.module.css";
import { PublicReportFrame, PublicReportSkeleton } from "@/components/evaluate/PublicReportFrame";
import { ReportViewLogger } from "@/components/evaluate/ReportViewLogger";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { Pill } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import { evaluationViewFor } from "@/lib/evaluate/orders";
import { loadReleasedReview } from "@/lib/evaluate/premium-orders";
import { findLiveShare, verifyShare } from "@/lib/evaluate/shared-reports";
import { EVALUATION_DISCLAIMER } from "@/lib/evaluate/tiers";
import { date } from "@/lib/format";

/**
 * A released Premium report shared by the founder: the signed scorecard with the reviewers'
 * signatures, read without signing in. Citations aren't links here (the material stays
 * private). Each open is logged for the founder; turned-off links are not found.
 */
async function SharedReport({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const share = await findLiveShare(slug);
  if (!share) notFound();
  const [view, review, verification] = await Promise.all([
    evaluationViewFor(share.order.id, { signed: true }),
    loadReleasedReview(share.order),
    verifyShare(share),
  ]);
  if (!view || !review) notFound();

  return (
    <PublicReportFrame company={share.order.companyName}>
      <header className={s.publicHead}>
        <p className={s.eyebrow}>Premium evaluation · released {date(review.releasedAt)}</p>
        <h1 className={s.publicTitle}>{view.company}</h1>
        <p className={s.muted}>
          The AI draft was checked and signed by named RoundPath reviewers through six review gates. {EVALUATION_DISCLAIMER}
        </p>
        <div className={s.verifyLine}>
          {verification.matches ? <Pill tone="ok">Signed and unchanged</Pill> : <Pill tone="danger">Changed since it was shared</Pill>}
          <Link href={`/verify/${share.id}`}>See the verification page</Link>
        </div>
      </header>
      {verification.matches ? null : (
        <Alert tone="error" title="This report changed after it was shared">
          What you see differs from the signed report the founder shared. Ask them for a new link.
        </Alert>
      )}
      <ScorecardView view={view} review={review} />
      <ReportViewLogger slug={slug} />
    </PublicReportFrame>
  );
}

export default function SharedReportPage({ params }: PageProps<"/r/[slug]">) {
  return (
    <Suspense fallback={<PublicReportSkeleton label="Loading the report" />}>
      <SharedReport params={params} />
    </Suspense>
  );
}
