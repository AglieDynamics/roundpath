import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DeleteWorkspace } from "@/components/settings/DeleteWorkspace";
import s from "@/components/settings/settings.module.css";
import { WorkspaceNameForm } from "@/components/settings/WorkspaceNameForm";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { workspaceDeletionFacts } from "@/lib/account/deletion";
import { WORKSPACE_BLOCKER_MESSAGE, workspaceDeletionBlocker } from "@/lib/account/deletion-rules";
import { planSummary } from "@/lib/billing/status";
import { canView, planWithFeature, type Feature } from "@/lib/entitlements";
import { seatUsage } from "@/lib/members/membership";
import { PLANS, READ_ONLY_DAYS_AFTER_DOWNGRADE } from "@/lib/plans";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

type ExportLink = { path: string; label: string; format: "CSV" | "PDF" };

/** Founder exports, served by the Raise routes. CSV for spreadsheets, PDF for sharing. */
const FOUNDER_EXPORTS: readonly ExportLink[] = [
  { path: "raise/export/pipeline.csv", label: "Investor pipeline", format: "CSV" },
  { path: "raise/export/outreach.csv", label: "Outreach log", format: "CSV" },
  { path: "raise/export/tasks.csv", label: "Tasks", format: "CSV" },
  { path: "raise/export/submissions.csv", label: "Submissions", format: "CSV" },
  { path: "raise/export/deck-views.csv", label: "Deck views", format: "CSV" },
  { path: "raise/export/round-report.pdf", label: "Round report", format: "PDF" },
];

/** Investor exports; IC memos and LP reports download from their own pages. */
const INVESTOR_EXPORTS: readonly ExportLink[] = [{ path: "portfolio/deals/export", label: "Deal pipeline", format: "CSV" }];

const EXPORTS_BY_KIND = {
  founder: { feature: "raise_crm", links: FOUNDER_EXPORTS, intro: "Download your Raise workspace at any time" },
  investor: { feature: "portfolio", links: INVESTOR_EXPORTS, intro: "Download your deal pipeline at any time" },
} as const satisfies Record<WorkspaceContext["workspace"]["kind"], { feature: Feature; links: readonly ExportLink[]; intro: string }>;

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The workspace's exports, or what unlocks them. Linked from account and workspace deletion as #export. */
function ExportCard({ ctx }: { ctx: WorkspaceContext }) {
  const { feature, links, intro } = EXPORTS_BY_KIND[ctx.workspace.kind];
  const plan = planWithFeature(ctx.workspace.kind, feature);
  return (
    <div id="export">
      <Card title="Export your data">
        {canView(ctx.access, feature) ? (
          <Stack tight>
            <p className={s.muted}>
              Your data stays yours. {intro}; exports keep working for {READ_ONLY_DAYS_AFTER_DOWNGRADE} days after a plan
              ends, while the workspace is read-only.
              {ctx.workspace.kind === "investor" ? " IC memos and LP reports download from each deal and report." : null}
            </p>
            <ul className={s.exports}>
              {links.map((item) => (
                <li key={item.path}>
                  <a href={`/w/${ctx.workspace.slug}/${item.path}`}>
                    {item.label}
                    <span className={s.format}>{item.format}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Stack>
        ) : (
          <p className={s.muted}>
            Exports come with {plan ? PLANS[plan].name : "a paid plan"}. On the Free plan, your Shortlist downloads from the
            Shortlist page.
          </p>
        )}
      </Card>
    </div>
  );
}

/** Owners only: delete the workspace for everyone, once nothing is in the way. */
async function DeleteCard({ ctx, members }: { ctx: WorkspaceContext; members: number }) {
  const facts = await workspaceDeletionFacts(ctx.user.id, ctx.workspace.id);
  const blocker = facts ? workspaceDeletionBlocker(facts) : "not_owner";
  const everyone = members === 1 ? "everyone (you’re its only member)" : `all ${plural(members, "member")}`;
  return (
    <Card title="Delete this workspace" className={s.danger}>
      <Stack tight>
        <p className={s.muted}>
          Deletes {ctx.workspace.name} and everything in it for {everyone}. Download what you want to keep from{" "}
          <a href="#export">the exports above</a> first.
        </p>
        {blocker ? <Alert tone="warn">{WORKSPACE_BLOCKER_MESSAGE[blocker]}</Alert> : null}
        <DeleteWorkspace
          slug={ctx.workspace.slug}
          workspaceName={ctx.workspace.name}
          blocked={blocker !== null}
          consequence={
            <p>
              Everything in {ctx.workspace.name} is deleted for {everyone}: records, files, decks, data rooms and
              evaluations. Links you shared stop working, and a paid plan ends now without a refund for the rest of the
              period. This can’t be undone.
            </p>
          }
        />
      </Stack>
    </Card>
  );
}

async function Overview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const usage = await seatUsage(ctx.workspace.id, new Date());
  const base = `/w/${slug}/settings`;

  return (
    <>
      <PageHeader title="Workspace settings" description={`Name, plan, team and exports for ${ctx.workspace.name}.`} />
      <Stack>
        <Card title="Name">
          {hasRole(ctx, "owner") ? (
            <WorkspaceNameForm slug={slug} name={ctx.workspace.name} />
          ) : (
            <div className={s.readValue}>
              Workspace name
              <span>{ctx.workspace.name}</span>
              <p className={s.muted}>Only an owner can rename the workspace.</p>
            </div>
          )}
        </Card>

        <div className={s.grid}>
          <Link href={`${base}/billing`} className={s.linkCard}>
            <h2>Billing</h2>
            <p>Plan, payment method and invoices.</p>
            <span className={s.linkMeta}>{planSummary(ctx.access)}</span>
          </Link>
          <Link href={`${base}/members`} className={s.linkCard}>
            <h2>Members</h2>
            <p>Invite people and choose what they can do.</p>
            <span className={`${s.linkMeta} num`}>
              {plural(usage.members, "member")}
              {usage.pendingInvites > 0 ? ` · ${plural(usage.pendingInvites, "invite")} pending` : ""}
            </span>
          </Link>
          <Link href="/account" className={s.linkCard}>
            <h2>Your account</h2>
            <p>Your name, password and two-factor sign-in.</p>
            <span className={s.linkMeta}>Two-factor sign-in {ctx.user.twoFactorEnabled ? "on" : "off"}</span>
          </Link>
        </div>

        <ExportCard ctx={ctx} />

        {hasRole(ctx, "owner") ? <DeleteCard ctx={ctx} members={usage.members} /> : null}
      </Stack>
    </>
  );
}

export default function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}
