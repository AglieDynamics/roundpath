import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectCard, ConnectionCard, PausedConnectionCard } from "@/components/integrations/hubspot/ConnectionPanel";
import { HubspotPreview } from "@/components/integrations/hubspot/HubspotPreview";
import { SyncScope } from "@/components/integrations/hubspot/SyncScope";
import { SyncSettingsSection, SyncSettingsSkeleton } from "@/components/integrations/hubspot/SyncSettingsSection";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { sandboxOwner } from "@/lib/api/sandbox";
import { canUse, canView } from "@/lib/entitlements";
import { isHubspotConfigured } from "@/lib/integrations/hubspot/api";
import { loadConnectionSummary, loadSyncStats } from "@/lib/integrations/hubspot/connection";
import { readSyncSettings } from "@/lib/integrations/hubspot/mapping";
import { CONNECT_OUTCOME_MESSAGE, hubspotSettingsPath, parseConnectOutcome } from "@/lib/integrations/hubspot/oauth-state";
import { loadDealCards } from "@/lib/portfolio/deals";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";
import { DEAL_STAGES, type DealStage } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "HubSpot" };

const DESCRIPTION = "Send your deal pipeline to HubSpot: each deal, its company and the founder, kept up to date as deals move.";

async function dealsByStage(workspaceId: string): Promise<Record<DealStage, number>> {
  const counts = Object.fromEntries(DEAL_STAGES.map((stage) => [stage, 0])) as Record<DealStage, number>;
  for (const deal of await loadDealCards(workspaceId)) counts[deal.stage] += 1;
  return counts;
}

function lockedReason(ctx: WorkspaceContext): string | null {
  if (!hasRole(ctx, "owner")) return "Only workspace owners can change the HubSpot settings.";
  if (!canUse(ctx.access, "api")) return "The workspace is read-only, so these settings can’t change.";
  return null;
}

async function HubspotSettings({ params, searchParams }: Pick<PageProps<"/w/[slug]/settings/hubspot">, "params" | "searchParams">) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await requireWorkspace(slug);
  const header = <PageHeader title="HubSpot" description={DESCRIPTION} />;

  if (ctx.workspace.kind !== "investor") {
    return (
      <>
        {header}
        <EmptyState title="HubSpot connects to investor workspaces">
          Investors send their deal pipeline to HubSpot. Founder workspaces track their raise in RoundPath.
        </EmptyState>
      </>
    );
  }
  const owner = await sandboxOwner(ctx.workspace.id);
  if (owner) {
    return (
      <>
        {header}
        <EmptyState title="This is a sandbox" actions={<ButtonLink href={hubspotSettingsPath(owner.slug)}>Open {owner.name} settings</ButtonLink>}>
          Sandbox deals are sample data, so they don’t go to HubSpot. Connect HubSpot from the main workspace.
        </EmptyState>
      </>
    );
  }
  const outcome = parseConnectOutcome(query.hubspot);
  const message = outcome ? CONNECT_OUTCOME_MESSAGE[outcome] : null;
  const notice = message ? <Alert tone={message.tone}>{message.text}</Alert> : null;
  const connection = await loadConnectionSummary(ctx.workspace.id);
  const isOwner = hasRole(ctx, "owner");
  // Withdrawing access never depends on the plan or the server's HubSpot app.
  const paused = connection ? <PausedConnectionCard slug={slug} connection={connection} isOwner={isOwner} /> : null;

  if (!isHubspotConfigured()) {
    return (
      <Stack>
        {header}
        {notice}
        {paused}
        <EmptyState title="HubSpot isn’t available yet">
          RoundPath’s HubSpot app hasn’t been set up on this server. Once it is, workspace owners can connect HubSpot here.
        </EmptyState>
      </Stack>
    );
  }
  if (!canView(ctx.access, "api")) {
    const preview = await dealsByStage(ctx.workspace.id);
    return (
      <Stack>
        {header}
        {notice}
        {paused}
        <SoftWall
          ctx={ctx}
          feature="api"
          title="Keep HubSpot in step with your pipeline"
          description="Every deal, its company and the founder go to your HubSpot pipeline and stay up to date as deals move."
          preview={<HubspotPreview dealsByStage={preview} />}
        />
      </Stack>
    );
  }

  const stats = connection ? await loadSyncStats(connection) : null;
  const canManage = isOwner && canUse(ctx.access, "api");

  return (
    <Stack>
      {header}
      {notice}
      <ReadOnlyBanner ctx={ctx} feature="api" />
      {connection && stats ? (
        <>
          <ConnectionCard
            slug={slug}
            connection={connection}
            stats={stats}
            configured={readSyncSettings(connection.syncCursor) !== null}
            canManage={canManage}
            canDisconnect={isOwner}
          />
          <Suspense fallback={<SyncSettingsSkeleton />}>
            <SyncSettingsSection
              slug={slug}
              connection={connection}
              dealCount={stats.deals}
              locked={lockedReason(ctx)}
            />
          </Suspense>
        </>
      ) : (
        <ConnectCard slug={slug} canManage={canManage} isOwner={isOwner} />
      )}
      <SyncScope />
    </Stack>
  );
}

export default function HubspotSettingsPage({ params, searchParams }: PageProps<"/w/[slug]/settings/hubspot">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <HubspotSettings params={params} searchParams={searchParams} />
    </Suspense>
  );
}
