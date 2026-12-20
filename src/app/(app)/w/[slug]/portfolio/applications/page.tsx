import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApplicationsList } from "@/components/intake/triage/ApplicationsList";
import { ViewTabs } from "@/components/intake/triage/ViewTabs";
import s from "@/components/intake/triage/triage.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { countByStatus, listForTriage } from "@/lib/intake/applications";
import { loadPitchForm } from "@/lib/intake/forms";
import { TRIAGE_VIEW_LABEL, TRIAGE_VIEW_STATUSES, readTriageView, type TriageView } from "@/lib/intake/triage-rules";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Applications" };

const DESCRIPTION =
  "Pitches from your form and the API, ranked by fit with your thesis. The score orders the list; every decision is yours.";

const EMPTY: Record<TriageView, { title: string; body: string }> = {
  review: { title: "Nothing to review", body: "New applications land here, highest fit first, with their checks and deck." },
  active: { title: "Nothing in progress", body: "Applications you move to screening or diligence show here, with their deal." },
  closed: { title: "Nothing closed yet", body: "Applications you pass on or invest in show here." },
  all: { title: "No applications yet", body: "Share your pitch form link and applications arrive here, scored against your thesis." },
};

async function Applications({ params, searchParams }: PageProps<"/w/[slug]/portfolio/applications">) {
  const { slug } = await params;
  const { view: rawView } = await searchParams;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;
  const view = readTriageView(rawView);
  const base = `/w/${slug}/portfolio/applications`;
  const formSettings = `/w/${slug}/settings/pitch-form`;

  const [rows, counts, form] = await Promise.all([
    listForTriage(workspaceId, TRIAGE_VIEW_STATUSES[view]),
    countByStatus(workspaceId),
    loadPitchForm(workspaceId),
  ]);
  const now = new Date();

  if (!canView(ctx.access, "portfolio")) {
    return (
      <>
        <PageHeader title="Applications" description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="portfolio"
          title="Rank every pitch against your thesis"
          description="Founders apply through your own form; each application gets submission checks, a fit score and a scorecard of the deck."
          preview={
            rows.length > 0 ? (
              <ApplicationsList rows={rows} base={base} now={now} />
            ) : (
              <div className={s.preview}>
                <b>{ctx.workspace.name}: applications</b>
                <p className={s.muted}>
                  Your form would live at /apply/{form?.slug ?? slug}. Each pitch arrives with its checks, fit score and deck,
                  highest fit first.
                </p>
              </div>
            )
          }
        />
      </>
    );
  }

  return (
    <Stack>
      <PageHeader
        title="Applications"
        description={DESCRIPTION}
        actions={
          <ButtonLink href={formSettings} variant="secondary">
            Pitch form settings
          </ButtonLink>
        }
      />
      <ReadOnlyBanner ctx={ctx} feature="portfolio" />
      <ViewTabs base={base} current={view} counts={counts} />
      {rows.some((row) => row.fitScore !== null && row.thesisSet === false) ? (
        <Alert title="No thesis set">
          Applications scored without a thesis can’t be ranked by fit. <Link href={`/w/${slug}/portfolio/sourcing`}>Set your thesis in Sourcing</Link>{" "}
          and new applications are ranked against it.
        </Alert>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          title={EMPTY[view].title}
          actions={
            !form ? (
              <ButtonLink href={formSettings}>Set up your pitch form</ButtonLink>
            ) : view !== "all" ? (
              <ButtonLink href={`${base}?view=all`} variant="secondary">
                See all applications
              </ButtonLink>
            ) : null
          }
        >
          {EMPTY[view].body}
        </EmptyState>
      ) : (
        <section aria-label={`${TRIAGE_VIEW_LABEL[view]} applications`}>
          <ApplicationsList rows={rows} base={base} now={now} />
        </section>
      )}
    </Stack>
  );
}

export default function ApplicationsPage(props: PageProps<"/w/[slug]/portfolio/applications">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <Applications {...props} />
    </Suspense>
  );
}
