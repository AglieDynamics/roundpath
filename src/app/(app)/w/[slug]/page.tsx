import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { date } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { requireWorkspace } from "@/lib/session";

async function Home({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind === "founder") redirect(`/w/${slug}/raise`);

  const { access } = ctx;
  return (
    <>
      <PageHeader
        title={ctx.workspace.name}
        description="Your investor workspace. Portfolio brings deal flow, diligence, positions and LP reporting into one place."
        actions={
          <ButtonLink href={`/w/${slug}/settings/billing`} variant="secondary">
            {PLANS[access.plan].name} plan
          </ButtonLink>
        }
      />
      <Stack>
        {access.trial ? (
          <Alert tone="ok" title={`${PLANS[access.trial.plan].name} trial`}>
            Your trial runs until {date(access.trial.endsAt)}.
          </Alert>
        ) : null}
        <Card title="What’s available today">
          <Stack tight>
            <p>
              Search the 18,554-investor directory and run Match to see how funds rank for a given stage, sector,
              geography and round size. Invite your team from Settings.
            </p>
            <div>
              <ButtonLink href="/match">Open Match</ButtonLink>
            </div>
          </Stack>
        </Card>
        <Card title="Coming in the Portfolio release">
          <p>
            Deal pipeline with diligence checklists, a pitch form for your website with scored applications,
            positions and marks, founder monthly updates, fund metrics and LP reporting. Your plan and trial carry
            over when it opens.
          </p>
        </Card>
      </Stack>
    </>
  );
}

export default function WorkspaceHome({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Home params={params} />
    </Suspense>
  );
}
