import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { developerGate } from "@/components/api/DeveloperGate";
import { AddEndpointButton, EndpointActions, ResendButton } from "@/components/api/EndpointDialogs";
import { WebhookDocs } from "@/components/api/WebhookDocs";
import s from "@/components/api/api.module.css";
import w from "@/components/api/webhooks.module.css";
import { PageHeader, Pill, Stack, type Tone } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { findSandbox } from "@/lib/api/sandbox";
import { canUse } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { dateTime } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { hasRole, requireWorkspace } from "@/lib/session";
import { listEndpoints, listRecentDeliveries, type DeliverySummary } from "@/lib/webhooks/endpoints";

export const metadata: Metadata = { title: "Webhooks" };

const PAGE = {
  title: "Webhooks",
  description: "Send events to your own systems as they happen: new applications, scores, decisions, deals, marks and updates.",
  section: "webhooks",
  wallTitle: "Get events as they happen",
  wallDescription: "Signed webhooks tell your CRM or data warehouse about every application, score, decision, deal move and mark.",
} as const;

const RECENT_DELIVERIES = 50;

function deliveryState(d: Pick<DeliverySummary, "status" | "attempts">): { label: string; tone: Tone } {
  if (d.status === "succeeded") return { label: "Delivered", tone: "ok" };
  if (d.status === "failed") return { label: "Failed", tone: "danger" };
  return d.attempts > 0 ? { label: "Retrying", tone: "warn" } : { label: "Queued", tone: "neutral" };
}

function attemptsLabel(n: number): string {
  return n === 0 ? "not sent yet" : `${n} attempt${n === 1 ? "" : "s"}`;
}

async function Webhooks({ params, searchParams }: Pick<PageProps<"/w/[slug]/settings/webhooks">, "params" | "searchParams">) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await requireWorkspace(slug);
  const blocked = await developerGate(ctx, PAGE, absoluteUrl("/api/v1", env.APP_URL));
  if (blocked) return blocked;

  const sandbox = await findSandbox(ctx.workspace.id);
  const target = query.env === "test" && sandbox ? "test" : "live";
  const workspaceId = target === "test" && sandbox ? sandbox.id : ctx.workspace.id;
  const [endpoints, deliveries] = await Promise.all([listEndpoints(workspaceId), listRecentDeliveries(workspaceId, RECENT_DELIVERIES)]);
  const isOwner = hasRole(ctx, "owner");
  const canEdit = isOwner && canUse(ctx.access, "api");
  const base = `/w/${slug}/settings/webhooks`;

  return (
    <Stack>
      <PageHeader title={PAGE.title} description={PAGE.description} actions={<AddEndpointButton slug={slug} env={target} disabled={!canEdit} />} />
      <ReadOnlyBanner ctx={ctx} feature="api" />
      {isOwner ? null : <Alert>Only workspace owners can add, change or resend to endpoints.</Alert>}

      {sandbox ? (
        <nav className={w.envSwitch} aria-label="Environment">
          <Link href={base} aria-current={target === "live" ? "page" : undefined}>
            Live
          </Link>
          <Link href={`${base}?env=test`} aria-current={target === "test" ? "page" : undefined}>
            Sandbox
          </Link>
        </nav>
      ) : null}
      {target === "test" ? <Alert>These endpoints get events from {sandbox?.name}, marked livemode false. Your live endpoints are separate.</Alert> : null}

      <section className={s.section} aria-labelledby="endpoints-title">
        <div className={s.sectionHead}>
          <h2 id="endpoints-title">Endpoints</h2>
          <p>Each endpoint gets the events it subscribes to, signed with its own secret.</p>
        </div>
        {endpoints.length === 0 ? (
          <EmptyState title="No endpoints yet">
            {canEdit
              ? "Add an endpoint with the button above. Its signing secret is shown once, when you add it."
              : "Endpoints an owner adds show here."}
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {endpoints.map((endpoint) => (
              <li key={endpoint.id} className={s.row}>
                <div className={s.rowMain}>
                  <div className={s.rowTitle}>
                    <span className={w.url}>{endpoint.url}</span>
                    <Pill tone={endpoint.active ? "ok" : "neutral"}>{endpoint.active ? "On" : "Off"}</Pill>
                  </div>
                  <div className={w.eventPills} aria-label="Events">
                    {endpoint.events.map((event) => (
                      <Pill key={event}>{event}</Pill>
                    ))}
                  </div>
                  <span className={s.meta}>Added {dateTime(endpoint.createdAt)}</span>
                </div>
                {canEdit ? <EndpointActions slug={slug} env={target} endpoint={endpoint} /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={s.section} aria-labelledby="deliveries-title">
        <div className={s.sectionHead}>
          <h2 id="deliveries-title">Recent deliveries</h2>
          <p>The last {RECENT_DELIVERIES} across your endpoints, newest first.</p>
        </div>
        {deliveries.length === 0 ? (
          <EmptyState title="No deliveries yet">
            {target === "test"
              ? "Submit an application with a test key and its events show here."
              : "Events show here once an endpoint is subscribed and something happens, such as a new application."}
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {deliveries.map((delivery) => {
              const state = deliveryState(delivery);
              return (
                <li key={delivery.id} className={s.row}>
                  <div className={s.rowMain}>
                    <div className={s.rowTitle}>
                      <span className={s.mono}>{delivery.event}</span>
                      <Pill tone={state.tone}>{state.label}</Pill>
                      <span className={`${s.meta} num`}>{attemptsLabel(delivery.attempts)}</span>
                    </div>
                    <span className={`${s.meta} ${s.mono}`}>{delivery.endpointUrl}</span>
                    <span className={`${s.meta} num`}>
                      Created {dateTime(delivery.createdAt)}
                      {delivery.responseStatus !== null ? ` · answered ${delivery.responseStatus}` : ""}
                      {delivery.deliveredAt ? ` · delivered ${dateTime(delivery.deliveredAt)}` : ""}
                      {delivery.status === "pending" && delivery.attempts > 0 ? ` · next attempt ${dateTime(delivery.nextAttemptAt)}` : ""}
                    </span>
                    {delivery.responseSnippet ? (
                      <details className={w.snippet}>
                        <summary>Response</summary>
                        <pre>{delivery.responseSnippet}</pre>
                      </details>
                    ) : null}
                  </div>
                  {canEdit ? <ResendButton slug={slug} env={target} deliveryId={delivery.id} event={delivery.event} /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <WebhookDocs />
    </Stack>
  );
}

export default function WebhooksPage({ params, searchParams }: PageProps<"/w/[slug]/settings/webhooks">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Webhooks params={params} searchParams={searchParams} />
    </Suspense>
  );
}
