import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBand } from "@/components/site/PageBand";
import { PipelineProvider, PipelineSetupNote, PipelineToolbar } from "@/components/site/Pipeline";
import { SectionError } from "@/components/site/SectionError";
import site from "@/components/site/site.module.css";
import { ShortlistIntro } from "@/components/shortlist/ShortlistIntro";
import { ShortlistTable, type ShortlistRowData } from "@/components/shortlist/ShortlistTable";
import s from "@/components/shortlist/shortlist.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, Stack } from "@/components/ui/Layout";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { listShortlist } from "@/lib/directory/shortlist";
import { SHORTLIST_STATUSES, SHORTLIST_STATUS_LABEL } from "@/lib/directory/shortlist-model";
import { FREE_LIMITS, getViewer } from "@/lib/directory/viewer";
import { integer } from "@/lib/format";
import { getMatchProfile, pipelineCandidates } from "@/lib/match/server";

export const metadata: Metadata = {
  title: "Shortlist",
  description: "Track the investors you plan to approach, with status, notes and CSV export.",
};

async function ShortlistContent() {
  const viewer = await getViewer();
  if (!viewer) return <ShortlistIntro limit={FREE_LIMITS.shortlist} />;

  const [entries, profile] = await Promise.all([listShortlist(viewer.user.id), getMatchProfile(viewer.user.id)]);
  const limit = viewer.limits.shortlist;

  if (entries.length === 0) {
    return (
      <EmptyState
        title="Nothing saved yet"
        actions={
          <>
            <ButtonLink href="/match">Run Match</ButtonLink>
            <ButtonLink href="/directory" variant="secondary">
              Browse the directory
            </ButtonLink>
          </>
        }
      >
        Use Save on any match or directory card. You can keep up to {integer(limit)} investors here.
      </EmptyState>
    );
  }

  const fit = new Map(
    profile ? (await pipelineCandidates(entries.map((e) => e.id), profile)).map((c) => [c.investorId, c.matchScore]) : [],
  );
  const rows: ShortlistRowData[] = entries.map((e) => ({
    id: e.id,
    name: e.name,
    type: e.type,
    location: e.location,
    faviconUrl: e.faviconUrl,
    status: e.status,
    note: e.note,
    score: fit.get(e.id) ?? null,
  }));
  const [firstWorkspace, ...otherWorkspaces] = viewer.pipelineWorkspaces;

  return (
    <Stack>
      <div className={s.head}>
        <p className={s.count}>
          <span className="num">{integer(entries.length)}</span> of <span className="num">{integer(limit)}</span> saved
        </p>
        <a className={s.exportLink} href="/shortlist/export" download>
          Export CSV
        </a>
      </div>
      {entries.length >= limit ? (
        <Alert tone="warn" title="Your shortlist is full">
          Remove an investor to save another.
        </Alert>
      ) : null}
      <Kpis
        items={SHORTLIST_STATUSES.map((status) => ({
          label: SHORTLIST_STATUS_LABEL[status],
          value: integer(entries.filter((e) => e.status === status).length),
        }))}
      />
      <p className={s.meta}>
        {profile
          ? "Fit is each investor’s Match score against the round you last matched."
          : "Run Match to see how each investor fits your round."}
      </p>
      {firstWorkspace ? (
        <PipelineProvider workspaces={[firstWorkspace, ...otherWorkspaces]} investorIds={rows.map((r) => r.id)} match={null}>
          <PipelineToolbar />
          <ShortlistTable rows={rows} pipeline />
        </PipelineProvider>
      ) : (
        <>
          <PipelineSetupNote />
          <ShortlistTable rows={rows} pipeline={false} />
        </>
      )}
    </Stack>
  );
}

export default function ShortlistPage() {
  return (
    <>
      <PageBand kicker="Shortlist" title="Investors you plan to approach">
        Track status and notes for each investor you saved, export the list, or move it into your round pipeline.
      </PageBand>
      <div className={`wrap ${site.main}`}>
        <SectionError title="Your shortlist didn’t load">
          <Suspense fallback={<PageSkeleton blocks={4} />}>
            <ShortlistContent />
          </Suspense>
        </SectionError>
      </div>
    </>
  );
}
