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

function accountLabel(connection: ConnectionSummary): string {
  return connection.accountLabel ?? `HubSpot account ${connection.accountId}`;
}

/**
 * A connection the workspace can't use (the plan no longer includes HubSpot, or the server's
 * HubSpot app is gone): nothing syncs, but owners can still withdraw RoundPath's access.
 */
export function PausedConnectionCard({ slug, connection, isOwner }: { slug: string; connection: ConnectionSummary; isOwner: boolean }) {
  const label = accountLabel(connection);
  return (
    <Card className={s.card}>
      <div className={s.head}>
        <div className={s.title}>
          <h2>
            {label}
            <Pill tone="neutral">Paused</Pill>
          </h2>
          <p>Nothing is sent to HubSpot now, but RoundPath still has access to this account until an owner disconnects it.</p>
        </div>
        {isOwner ? (
          <div className={s.actions}>
            <DisconnectHubspot slug={slug} accountLabel={label} />
          </div>
        ) : null}
      </div>
      {isOwner ? null : <Alert>Only workspace owners can disconnect HubSpot.</Alert>}
    </Card>
  );
}

/** After connecting: the account, its state, what has been synced and the last problem. */
export function ConnectionCard({
  slug,
  connection,
  stats,
  configured,
  canManage,
  canDisconnect,
}: {
  slug: string;
  connection: ConnectionSummary;
  stats: SyncStats;
  /** A pipeline and stage mapping are saved. */
  configured: boolean;
  /** Owner on a plan that allows changes: may reconnect. */
  canManage: boolean;
  /** Owner on any plan. */
  canDisconnect: boolean;
}) {
  const state = status(connection, configured);
  const label = accountLabel(connection);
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
        {canManage || canDisconnect ? (
          <div className={s.actions}>
            {canManage ? <ConnectHubspotButton slug={slug} label="Reconnect" variant={broken ? "primary" : "secondary"} /> : null}
            {canDisconnect ? <DisconnectHubspot slug={slug} accountLabel={label} /> : null}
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
