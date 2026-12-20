import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NewSubmissionButton } from "@/components/raise/submissions/SubmissionDialogs";
import { SubmissionsPreview, SubmissionsTable } from "@/components/raise/submissions/SubmissionsTable";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { integer, isoDate, percent } from "@/lib/format";
import { listBoardInvestors, listDeckVersions } from "@/lib/raise/decks";
import { REMINDER_AFTER_DAYS, submissionKpis } from "@/lib/raise/submission-rules";
import { listSubmissions } from "@/lib/raise/submissions";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Submissions" };

const DESCRIPTION =
  "Every fund portal, accelerator and investor form you submit to, with the reply. We remind you when one goes 14 days without an answer.";

async function Submissions({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const workspaceId = ctx.workspace.id;

  const [rows, decks, investors] = await Promise.all([
    listSubmissions(workspaceId),
    listDeckVersions(workspaceId),
    listBoardInvestors(workspaceId),
  ]);
  const today = isoDate(new Date());

  if (!canView(ctx.access, "raise_crm")) {
    return (
      <>
        <PageHeader title="Submissions" description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="Track every submission and its reply"
          description={`See your reply rate, which submissions led to a meeting, and get a reminder after ${REMINDER_AFTER_DAYS} days without a reply.`}
          preview={<SubmissionsPreview rows={rows} investors={investors} today={today} />}
        />
      </>
    );
  }

  const canEdit = canUse(ctx.access, "raise_crm") && hasRole(ctx, "member");
  const choices = {
    decks: decks.map((d) => ({ id: d.id, label: d.label, version: d.version })),
    investors: investors.map((i) => ({ id: i.id, name: i.name })),
  };
  const kpis = submissionKpis(rows, today);

  return (
    <Stack>
      <PageHeader
        title="Submissions"
        description={DESCRIPTION}
        actions={<NewSubmissionButton slug={slug} disabled={!canEdit} {...choices} />}
      />
      <ReadOnlyBanner ctx={ctx} feature="raise_crm" />

      {rows.length === 0 ? (
        <EmptyState title="No submissions logged">
          Log each fund portal, accelerator or investor form when you submit. Reply rates and reminders start from the
          first one.
        </EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              { label: "Submissions", value: integer(kpis.total) },
              { label: "Reply rate", value: percent(kpis.replyRate, { ratio: true, digits: 0 }) },
              { label: "Led to a meeting", value: integer(kpis.meetings) },
              { label: `Waiting ${REMINDER_AFTER_DAYS}+ days`, value: integer(kpis.overdue) },
            ]}
          />
          <SubmissionsTable rows={rows} today={today} edit={{ slug, disabled: !canEdit, ...choices }} />
        </>
      )}
    </Stack>
  );
}

export default function SubmissionsPage({ params }: PageProps<"/w/[slug]/raise/submissions">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Submissions params={params} />
    </Suspense>
  );
}
