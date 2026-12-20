import type { ReactNode } from "react";
import { canView, planWithFeature, type Feature } from "@/lib/entitlements";
import { PLANS } from "@/lib/plans";
import { hasRole, type WorkspaceContext } from "@/lib/session";
import { date } from "@/lib/format";
import { ButtonLink } from "./Button";
import { Alert } from "./States";
import { StartTrialButton } from "./StartTrialButton";
import s from "./ui.module.css";

/**
 * The paywall. Per the spec it is a soft wall: it shows a preview built from the
 * workspace's own data with an upgrade button, never an empty screen.
 */
export function SoftWall({
  ctx,
  feature,
  title,
  description,
  preview,
}: {
  ctx: WorkspaceContext;
  feature: Feature;
  title: string;
  description: ReactNode;
  preview: ReactNode;
}) {
  const plan = planWithFeature(ctx.workspace.kind, feature);
  const planName = plan ? PLANS[plan].name : "a paid plan";
  const isOwner = hasRole(ctx, "owner");
  const billing = `/w/${ctx.workspace.slug}/settings/billing`;

  return (
    <section className={s.wall} aria-labelledby="wall-title">
      <div className={s.wallHead}>
        <div>
          <h2 id="wall-title">{title}</h2>
          <p>
            {description} Included in {planName}.
          </p>
        </div>
        <div className={s.actions}>
          {isOwner && ctx.access.canStartTrial ? <StartTrialButton slug={ctx.workspace.slug} /> : null}
          <ButtonLink href={billing} variant={isOwner && ctx.access.canStartTrial ? "secondary" : "primary"}>
            See plans
          </ButtonLink>
        </div>
      </div>
      {!isOwner ? <Alert>Only the workspace owner can start a trial or change the plan.</Alert> : null}
      <div className={s.wallPreview} aria-label="Preview of your data">
        {preview}
      </div>
    </section>
  );
}

/** Banner for read-only workspaces: data stays visible and exportable, edits are paused. */
export function ReadOnlyBanner({ ctx, feature }: { ctx: WorkspaceContext; feature: Feature }) {
  if (ctx.access.mode !== "read_only" || !canView(ctx.access, feature)) return null;
  return (
    <Alert tone="warn" title="Read-only">
      Your plan has ended. Everything stays visible and exportable until {date(ctx.access.readOnlyUntil)}. Choose a
      plan in Billing to make changes again.
    </Alert>
  );
}
