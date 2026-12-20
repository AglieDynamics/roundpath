import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Layout";
import { Alert, EmptyState, Skeleton } from "@/components/ui/States";
import { hubspotSession, loadDealPipelines, type HubspotConnection } from "@/lib/integrations/hubspot/connection";
import { HubspotError } from "@/lib/integrations/hubspot/errors";
import { readSyncSettings, type DealPipeline } from "@/lib/integrations/hubspot/mapping";
import { hubspotSettingsPath } from "@/lib/integrations/hubspot/oauth-state";
import { HubspotSettingsForm } from "./HubspotSettingsForm";
import s from "./hubspot.module.css";

const TITLE = "Pipeline and stages";

export function SyncSettingsSkeleton() {
  return (
    <Card title={TITLE}>
      <div className={s.form} role="status" aria-label="Loading your HubSpot pipelines">
        <Skeleton height={44} width={320} />
        <div className={s.mapping}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={68} />
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Loads the account's live pipelines from HubSpot and renders the mapping form. */
export async function SyncSettingsSection({
  slug,
  connection,
  dealCount,
  locked,
}: {
  slug: string;
  connection: HubspotConnection;
  dealCount: number;
  locked: string | null;
}) {
  if (connection.status !== "active") {
    return (
      <Card title={TITLE}>
        <Alert tone="warn">Reconnect HubSpot to change the pipeline or stages. Your saved choices are kept.</Alert>
      </Card>
    );
  }

  let pipelines: DealPipeline[];
  try {
    pipelines = await loadDealPipelines(hubspotSession(connection));
  } catch (error) {
    if (!(error instanceof HubspotError)) throw error;
    return (
      <Card title={TITLE}>
        <div className={s.form}>
          <Alert tone="error" title="We couldn’t load your HubSpot pipelines">
            {error.plain}
          </Alert>
          <div>
            <ButtonLink href={hubspotSettingsPath(slug)} variant="secondary">
              Try again
            </ButtonLink>
          </div>
        </div>
      </Card>
    );
  }

  const [first, ...rest] = pipelines;
  if (!first) {
    return (
      <Card title={TITLE}>
        <EmptyState title="No deal pipelines in HubSpot" actions={<ButtonLink href={hubspotSettingsPath(slug)} variant="secondary">Check again</ButtonLink>}>
          Create a deal pipeline in HubSpot, then check again here.
        </EmptyState>
      </Card>
    );
  }

  return (
    <Card title={TITLE}>
      <HubspotSettingsForm
        slug={slug}
        pipelines={[first, ...rest]}
        saved={readSyncSettings(connection.syncCursor)}
        dealCount={dealCount}
        locked={locked}
      />
    </Card>
  );
}
