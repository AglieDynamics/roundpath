import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import s from "@/components/settings/settings.module.css";
import { WorkspaceNameForm } from "@/components/settings/WorkspaceNameForm";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { planSummary } from "@/lib/billing/status";
import { seatUsage } from "@/lib/members/membership";
import { READ_ONLY_DAYS_AFTER_DOWNGRADE } from "@/lib/plans";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

/** Founder exports, served by the Raise routes. CSV for spreadsheets, PDF for sharing. */
const EXPORTS = [
  { file: "pipeline.csv", label: "Investor pipeline", format: "CSV" },
  { file: "outreach.csv", label: "Outreach log", format: "CSV" },
  { file: "tasks.csv", label: "Tasks", format: "CSV" },
  { file: "submissions.csv", label: "Submissions", format: "CSV" },
  { file: "deck-views.csv", label: "Deck views", format: "CSV" },
  { file: "round-report.pdf", label: "Round report", format: "PDF" },
] as const;

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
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

        {ctx.workspace.kind === "founder" ? (
          <Card title="Export your data">
            <Stack tight>
              <p className={s.muted}>
                Your data stays yours. Download your Raise workspace at any time; exports keep working for{" "}
                {READ_ONLY_DAYS_AFTER_DOWNGRADE} days after a plan ends, while the workspace is read-only.
              </p>
              <ul className={s.exports}>
                {EXPORTS.map((item) => (
                  <li key={item.file}>
                    <a href={`/w/${slug}/raise/export/${item.file}`}>
                      {item.label}
                      <span className={s.format}>{item.format}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </Stack>
          </Card>
        ) : null}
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
