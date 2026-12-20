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
import { AI_SCORECARD_LABEL, EVALUATION_DISCLAIMER } from "@/lib/evaluate/tiers";
import { date } from "@/lib/format";

/**
 * A shared report, read without signing in. Either a released Premium report the founder
 * shared, with the reviewers' signatures, or the AI scorecard of a founder's application that
 * the investor's pitch form shares with them, labelled as not reviewed by a person and showing
 * the scorecard alone. Citations aren't links here (the material stays private). Each open is
 * logged for the workspace that shared it; turned-off links are not found.
 */
async function SharedReport({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const share = await findLiveShare(slug);
  if (!share) notFound();
  const signed = share.kind === "signed";
  const [view, review, verification] = await Promise.all([
    evaluationViewFor(share.order.id, { signed }),
    signed ? loadReleasedReview(share.order) : null,
    verifyShare(share),
  ]);
  if (!view || (signed && !review)) notFound();
  const sharedBy = signed ? "the founder" : share.workspaceName;

  return (
    <PublicReportFrame company={share.order.companyName}>
      <header className={s.publicHead}>
        <p className={s.eyebrow}>
          {review ? `Premium evaluation · released ${date(review.releasedAt)}` : `AI scorecard · ${date(share.order.releasedAt)}`}
        </p>
        <h1 className={s.publicTitle}>{view.company}</h1>
        <p className={s.muted}>
          {signed
            ? "The AI draft was checked and signed by named RoundPath reviewers through six review gates."
            : `The scorecard of the deck you sent with your application to ${share.workspaceName}. Claude read the deck and scored it; no RoundPath reviewer checked it.`}{" "}
          {EVALUATION_DISCLAIMER}
        </p>
        <div className={s.verifyLine}>
          {signed ? null : <Pill tone="accent">{AI_SCORECARD_LABEL}</Pill>}
          {verification.matches ? (
            <Pill tone="ok">{signed ? "Signed and unchanged" : "Unchanged since it was shared"}</Pill>
          ) : (
            <Pill tone="danger">Changed since it was shared</Pill>
          )}
          <Link href={`/verify/${share.id}`}>See the verification page</Link>
        </div>
      </header>
      {verification.matches ? null : (
        <Alert tone="error" title={signed ? "This report changed after it was shared" : "This scorecard changed after it was shared"}>
          {`What you see differs from the ${signed ? "signed report" : "scorecard"} ${sharedBy} shared. Ask them for a new link.`}
        </Alert>
      )}
      <ScorecardView view={view} review={review ?? undefined} />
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
