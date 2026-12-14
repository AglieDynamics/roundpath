import { Card, Kpis, Pill, type Tone } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import { date, dateTime, integer } from "@/lib/format";
import type { ConnectionSummary, SyncStats } from "@/lib/integrations/hubspot/connection";
import { ConnectHubspotButton } from "./ConnectHubspotButton";
import { DisconnectHubspot } from "./DisconnectHubspot";
import s from "./hubspot.module.css";

/** Before connecting: what happens, and the button for owners. */
export function ConnectCard({ slug, canManage, isOwner }: { slug: string; canManage: boolean; isOwner: boolean }) {
  return (
    <Card className={s.card}>
      <div className={s.head}>
        <div className={s.title}>
          <h2>Connect your HubSpot account</h2>
          <p>
            You’ll sign in to HubSpot, pick the account and approve access to deals, companies and contacts. Then choose the pipeline
            and match your stages.
          </p>
        </div>
        <div className={s.actions}>
          <ConnectHubspotButton slug={slug} label="Connect HubSpot" disabled={!canManage} />
        </div>
      </div>
      {isOwner ? null : <Alert>Only workspace owners can connect HubSpot.</Alert>}
    </Card>
  );
}

function status(connection: ConnectionSummary, configured: boolean): { label: string; tone: Tone } {
  if (connection.status === "needs_reconnect") return { label: "Reconnect needed", tone: "danger" };
  if (connection.status === "disconnected") return { label: "Disconnected", tone: "neutral" };
  return configured ? { label: "Syncing", tone: "ok" } : { label: "Choose stages to start", tone: "warn" };
}

/** After connecting: the account, its state, what has been synced and the last problem. */
export function ConnectionCard({
  slug,
  connection,
  stats,
  configured,
  canManage,
}: {
  slug: string;
  connection: ConnectionSummary;
  stats: SyncStats;
  /** A pipeline and stage mapping are saved. */
  configured: boolean;
  canManage: boolean;
}) {
  const state = status(connection, configured);
  const label = connection.accountLabel ?? `HubSpot account ${connection.accountId}`;
  const broken = connection.status !== "active";
  return (
    <Card className={s.card}>
      <div className={s.head}>
        <div className={s.title}>
          <h2>
            {label}
            <Pill tone={state.tone}>{state.label}</Pill>
          </h2>
          <p>
            {broken
              ? "Nothing is sent until an owner reconnects HubSpot."
              : configured
                ? "New, edited and moved deals go to HubSpot in the background, usually within seconds."
                : "Choose the pipeline and match your stages below to start sending deals."}
          </p>
        </div>
        {canManage ? (
          <div className={s.actions}>
            <ConnectHubspotButton slug={slug} label="Reconnect" variant={broken ? "primary" : "secondary"} />
            <DisconnectHubspot slug={slug} accountLabel={label} />
          </div>
        ) : null}
      </div>

      {connection.lastError ? (
        <Alert tone={broken ? "error" : "warn"} title="Last problem">
          {connection.lastError}
        </Alert>
      ) : null}

      <Kpis
        items={[
          { label: "Deals in HubSpot", value: `${integer(stats.syncedDeals)} of ${integer(stats.deals)}` },
          { label: "Companies", value: integer(stats.companies) },
          { label: "Founder contacts", value: integer(stats.contacts) },
        ]}
      />

      <dl className={s.facts}>
        <div>
          <dt>HubSpot account ID</dt>
          <dd className="num">{connection.accountId}</dd>
        </div>
        <div>
          <dt>Connected by</dt>
          <dd>
            {connection.connectedByName ?? "A former member"}, {date(connection.createdAt)}
          </dd>
        </div>
        <div>
          <dt>Last sync</dt>
          <dd className="num">{connection.lastSyncedAt ? dateTime(connection.lastSyncedAt) : "Not yet"}</dd>
        </div>
      </dl>
    </Card>
  );
}
