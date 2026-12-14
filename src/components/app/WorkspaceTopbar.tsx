import Image from "next/image";
import Link from "next/link";
import { BILLING_STATE_LABEL } from "@/lib/billing/status";
import { PLANS } from "@/lib/plans";
import { getStaffRole, listWorkspaces, requireWorkspace } from "@/lib/session";
import { NavTabs, type NavItem } from "./NavTabs";
import { UserMenu } from "./UserMenu";
import s from "./app.module.css";

const KIND_LABEL = { founder: "Raise", investor: "Portfolio" } as const;

function navFor(slug: string, kind: "founder" | "investor"): NavItem[] {
  const base = `/w/${slug}`;
  if (kind === "founder") {
    return [
      { href: `${base}/raise`, label: "Pipeline", exact: true, also: [`${base}/raise/investors`] },
      { href: `${base}/raise/decks`, label: "Decks and links" },
      { href: `${base}/raise/data-room`, label: "Data room" },
      { href: `${base}/raise/submissions`, label: "Submissions" },
      { href: `${base}/raise/tasks`, label: "Tasks" },
      { href: `${base}/raise/evaluations`, label: "Evaluations" },
      { href: `${base}/raise/listing`, label: "Listing" },
      { href: "/match", label: "Match" },
      { href: `${base}/settings`, label: "Settings" },
    ];
  }
  return [
    { href: `${base}/portfolio`, label: "Home", exact: true },
    { href: `${base}/portfolio/deals`, label: "Deals" },
    { href: `${base}/portfolio/applications`, label: "Applications" },
    { href: `${base}/portfolio/sourcing`, label: "Sourcing" },
    { href: `${base}/portfolio/companies`, label: "Companies" },
    { href: `${base}/portfolio/positions`, label: "Positions" },
    { href: `${base}/portfolio/fund`, label: "Fund" },
    { href: `${base}/portfolio/lps`, label: "LPs" },
    { href: `${base}/portfolio/reports`, label: "LP reports" },
    { href: `${base}/portfolio/coinvest`, label: "Co-invest" },
    { href: `${base}/settings`, label: "Settings" },
  ];
}

export async function WorkspaceTopbar({ slug }: { slug: string }) {
  const ctx = await requireWorkspace(slug);
  const [workspaces, staff] = await Promise.all([listWorkspaces(ctx.user.id), getStaffRole(ctx.user.id)]);
  const { access, workspace } = ctx;

  const planLabel =
    access.mode === "read_only"
      ? "Read-only"
      : access.trial
        ? `${PLANS[access.trial.plan].name} trial · ${access.trial.daysLeft} day${access.trial.daysLeft === 1 ? "" : "s"} left`
        : PLANS[access.plan].name;
  // Narrow screens give the workspace name the room: the pill stays only while the plan needs
  // attention (free, trial, read-only, failed payment); the full label is the link's name.
  const planShort =
    access.mode === "read_only"
      ? "Read-only"
      : access.trial
        ? `Trial · ${access.trial.daysLeft} day${access.trial.daysLeft === 1 ? "" : "s"}`
        : access.status === "past_due"
          ? BILLING_STATE_LABEL.past_due
          : access.mode === "free"
            ? PLANS.free.name
            : null;
  const planClass = [
    s.plan,
    access.mode === "full" ? s.planPaid : "",
    access.mode === "read_only" || access.status === "past_due" ? s.planWarn : "",
    planShort === null ? s.planWide : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <div className={`wrap ${s.topRow}`}>
        <Link href="/" className={s.mark} aria-label="RoundPath home">
          <Image src="/brand/mark.png" alt="" width={28} height={28} />
        </Link>
        <details className={`${s.menu} ${s.switcher}`}>
          <summary aria-label={`Workspace: ${workspace.name}. Switch workspace`} title={workspace.name}>
            <span className={s.workspaceName}>{workspace.name}</span>
            <span className={s.kind}>{KIND_LABEL[workspace.kind]}</span>
            <svg className={s.caret} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div className={s.panel}>
            <div className={s.panelLabel}>Your workspaces</div>
            {workspaces.map((w) => (
              <Link key={w.id} href={`/w/${w.slug}`} aria-current={w.id === workspace.id ? "true" : undefined}>
                {w.name}
                <span className={s.kind}>{KIND_LABEL[w.kind]}</span>
              </Link>
            ))}
            <div className={s.divider} />
            <Link href="/onboarding">New workspace</Link>
          </div>
        </details>
        <div className={s.right}>
          <Link href={`/w/${workspace.slug}/settings/billing`} className={planClass} aria-label={`Plan: ${planLabel}. Open billing`}>
            <i aria-hidden="true" />
            <span className={s.planLabel}>{planLabel}</span>
            {planShort ? <span className={s.planShort}>{planShort}</span> : null}
          </Link>
          <UserMenu name={ctx.user.name} email={ctx.user.email} isStaff={staff !== null} />
        </div>
      </div>
      <div className={`wrap ${s.navRow}`}>
        <NavTabs items={navFor(workspace.slug, workspace.kind)} />
      </div>
    </>
  );
}
