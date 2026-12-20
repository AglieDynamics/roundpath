import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ApiDocs } from "@/components/api/ApiDocs";
import { developerGate } from "@/components/api/DeveloperGate";
import { CreateKeyButton, RevokeKeyButton } from "@/components/api/KeyDialogs";
import { CreateSandboxButton, DeleteSandboxButton } from "@/components/api/SandboxActions";
import s from "@/components/api/api.module.css";
import { Card, PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { KEY_NAME_MAX, listApiKeys } from "@/lib/api/keys";
import { findSandbox } from "@/lib/api/sandbox";
import { canUse } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { date, dateTime, relativeDays } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "API" };

const PAGE = {
  title: "API",
  description: "Keys, a sandbox and the docs for connecting your own tools to your deal flow.",
  section: "api",
  wallTitle: "Connect your own tools",
  wallDescription:
    "Submit applications from your own form, read scores and checks, move applications and deals, and record positions, with keys, a sandbox and webhooks.",
} as const;

async function ApiSettings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const baseUrl = absoluteUrl("/api/v1", env.APP_URL);
  const blocked = await developerGate(ctx, PAGE, baseUrl);
  if (blocked) return blocked;

  const [keys, sandbox] = await Promise.all([listApiKeys(ctx.workspace.id), findSandbox(ctx.workspace.id)]);
  const isOwner = hasRole(ctx, "owner");
  const canEdit = isOwner && canUse(ctx.access, "api");
  const testKeys = keys.filter((k) => k.env === "test").length;
  const now = new Date();

  return (
    <Stack>
      <PageHeader
        title={PAGE.title}
        description={PAGE.description}
        actions={<CreateKeyButton slug={slug} disabled={!canEdit} nameMax={KEY_NAME_MAX} sandboxReady={Boolean(sandbox)} />}
      />
      <ReadOnlyBanner ctx={ctx} feature="api" />
      {isOwner ? null : <Alert>Only workspace owners can create and revoke keys or change the sandbox.</Alert>}

      <section className={s.section} aria-labelledby="keys-title">
        <div className={s.sectionHead}>
          <h2 id="keys-title">API keys</h2>
          <p>Each key is shown once, when it’s created. We store only a hash.</p>
        </div>
        {keys.length === 0 ? (
          <EmptyState title="No API keys yet">
            {canEdit
              ? "Create a test key to build against the sandbox, then a live key when you’re ready."
              : "Keys an owner creates show here with when they were last used."}
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {keys.map((key) => (
              <li key={key.id} className={s.row}>
                <div className={s.rowMain}>
                  <div className={s.rowTitle}>
                    {key.name}
                    <Pill tone={key.env === "live" ? "accent" : "neutral"}>{key.env === "live" ? "Live" : "Test"}</Pill>
                    <Pill>{key.canWrite ? "Read and write" : "Read only"}</Pill>
                  </div>
                  <span className={s.mono}>{key.prefix}…</span>
                  <span className={s.meta}>
                    Created {date(key.createdAt)}
                    {key.createdByName ? ` by ${key.createdByName}` : ""} ·{" "}
                    {key.lastUsedAt ? (
                      <>
                        last used{" "}
                        <time dateTime={key.lastUsedAt.toISOString()} title={dateTime(key.lastUsedAt)}>
                          {relativeDays(key.lastUsedAt, now)}
                        </time>
                      </>
                    ) : (
                      "never used"
                    )}
                  </span>
                </div>
                {canEdit ? (
                  <div className={s.rowActions}>
                    <RevokeKeyButton slug={slug} keyId={key.id} name={key.name} prefix={key.prefix} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card title="Sandbox">
        <div className={s.sandbox}>
          <p className={s.muted}>A test workspace for building your integration before it touches real applications.</p>
          <ul className={s.sandboxFacts}>
            <li>Test keys act only on the sandbox. Live keys never see it.</li>
            <li>Never billed. It starts with the same members as {ctx.workspace.name}.</li>
            <li>Sample applications, a deal, a position with marks and a monthly update, each labelled as sample data.</li>
            <li>Its webhook endpoints are separate from your live ones.</li>
          </ul>
          {sandbox ? (
            <>
              <p>
                Your sandbox is <Link href={`/w/${sandbox.slug}`}>{sandbox.name}</Link>{" "}
                <span className={s.mono}>({sandbox.slug})</span>.
              </p>
              {canEdit ? (
                <div>
                  <DeleteSandboxButton slug={slug} sandboxName={sandbox.name} testKeys={testKeys} />
                </div>
              ) : null}
            </>
          ) : canEdit ? (
            <CreateSandboxButton slug={slug} />
          ) : (
            <p className={s.muted}>No sandbox yet. An owner can create one here.</p>
          )}
        </div>
      </Card>

      <ApiDocs
        baseUrl={baseUrl}
        openApiUrl={absoluteUrl("/api/v1/openapi.json", env.APP_URL)}
        webhooksHref={`/w/${slug}/settings/webhooks`}
      />
    </Stack>
  );
}

export default function ApiSettingsPage({ params }: PageProps<"/w/[slug]/settings/api">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <ApiSettings params={params} />
    </Suspense>
  );
}
