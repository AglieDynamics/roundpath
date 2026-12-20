"use server";

import { refresh } from "next/cache";
import type Stripe from "stripe";
import { z } from "zod";
import { getDb } from "@/db";
import { demoRequests } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import {
  BILLING_INTERVALS,
  MAX_EXTRA_SEATS,
  PAID_PLANS,
  plansForKind,
  resolvePriceId,
  seatShortfall,
  sellsExtraSeats,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import { AUM_BAND_LABEL, AUM_BANDS } from "@/lib/billing/demo";
import { checkoutPrices, getStripe, stripePriceIds } from "@/lib/billing/stripe";
import { applyStripeSubscription, ensureStripeCustomer, getSubscriptionRow } from "@/lib/billing/subscriptions";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { seatUsage } from "@/lib/members/membership";
import { PLANS } from "@/lib/plans";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const NOT_CONNECTED = "Billing isn’t connected yet, so paid plans can’t be bought. You can still start a free trial.";

const extraSeats = z.coerce
  .number("Enter a whole number of seats, like 2")
  .int("Enter a whole number of seats, like 2")
  .min(0, "Seats can’t be negative")
  .max(MAX_EXTRA_SEATS, `For more than ${MAX_EXTRA_SEATS} extra seats, book a demo`);

const checkoutSchema = z.object({
  plan: z.enum(PAID_PLANS),
  interval: z.enum(BILLING_INTERVALS),
  extraSeats,
});

export type CheckoutInput = { plan: string; interval: string; extraSeats: string };

function billingUrl(slug: string, query = ""): string {
  return absoluteUrl(`/w/${slug}/settings/billing${query}`, env.APP_URL);
}

/** Fails when the plan can't seat the workspace's members and open invites. */
async function checkSeats(
  ctx: WorkspaceContext,
  plan: PaidPlanId,
  extraSeats: number,
): Promise<ReturnType<typeof fail> | null> {
  const usage = await seatUsage(ctx.workspace.id, new Date());
  const shortfall = seatShortfall(plan, extraSeats, usage.members + usage.pendingInvites);
  if (!shortfall) return null;
  return sellsExtraSeats(plan) ? fail("Add enough seats for your team.", { extraSeats: shortfall }) : fail(shortfall);
}

function isSubscribed(row: { status: string; stripeSubscriptionId: string | null } | null): boolean {
  return Boolean(row?.stripeSubscriptionId) && (row?.status === "active" || row?.status === "past_due");
}

/** Starts Stripe Checkout for a paid plan and returns its URL. Owners only. */
export async function startCheckoutAction(slug: string, input: CheckoutInput): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = checkoutSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { plan, interval } = parsed.data;
    if (!plansForKind(ctx.workspace.kind).includes(plan)) return fail("This plan isn’t available for this workspace.");

    const stripe = getStripe();
    const prices = checkoutPrices(plan, interval);
    if (!stripe || !prices) return fail(NOT_CONNECTED);

    const row = await getSubscriptionRow(ctx.workspace.id);
    if (isSubscribed(row)) {
      return fail("This workspace already has a subscription. Switch plans on its card below instead.");
    }

    const seats = prices.seatPriceId ? parsed.data.extraSeats : 0;
    const seatProblem = await checkSeats(ctx, plan, seats);
    if (seatProblem) return seatProblem;

    const customer = await ensureStripeCustomer(stripe, ctx.workspace, ctx.user.email);
    const metadata = { workspaceId: ctx.workspace.id, plan, interval };
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [{ price: prices.planPriceId, quantity: 1 }];
    if (prices.seatPriceId && seats > 0) lineItems.push({ price: prices.seatPriceId, quantity: seats });

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: ctx.workspace.id,
      line_items: lineItems,
      automatic_tax: { enabled: true },
      customer_update: { address: "auto", name: "auto" },
      tax_id_collection: { enabled: true },
      metadata,
      subscription_data: { metadata },
      success_url: billingUrl(slug, "?checkout=success"),
      cancel_url: billingUrl(slug, "?checkout=canceled"),
    });
    if (!session.url) throw new Error(`Stripe returned no URL for checkout session ${session.id}`);

    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "billing.checkout_start",
      targetType: "stripe_checkout_session",
      targetId: session.id,
      meta: { plan, interval, extraSeats: seats },
    });
    return ok({ url: session.url });
  } catch (error) {
    return toActionError(error);
  }
}

/** Opens the Stripe Customer Portal: payment method, invoices, billing details, cancellation. Owners only. */
export async function openBillingPortalAction(slug: string): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const stripe = getStripe();
    if (!stripe) return fail("Billing isn’t connected yet.");
    const row = await getSubscriptionRow(ctx.workspace.id);
    if (!row?.stripeCustomerId) return fail("There’s no billing account yet. Choose a plan first.");

    const portal = await stripe.billingPortal.sessions.create({
      customer: row.stripeCustomerId,
      return_url: billingUrl(slug),
    });
    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "billing.portal_open",
      targetType: "stripe_customer",
      targetId: row.stripeCustomerId,
    });
    return ok({ url: portal.url });
  } catch (error) {
    return toActionError(error);
  }
}

/** The subscription's RoundPath plan item and extra-seat item. */
function roundpathItems(subscription: Stripe.Subscription) {
  const ids = stripePriceIds();
  const kindOf = (item: Stripe.SubscriptionItem) => resolvePriceId(ids, item.price.id)?.kind;
  return {
    planItem: subscription.items.data.find((item) => kindOf(item) === "plan"),
    seatItem: subscription.items.data.find((item) => kindOf(item) === "seat"),
  };
}

/**
 * Changes a live subscription's plan, billing period or extra seats; Stripe prorates the
 * difference. Plan changes happen here rather than in the Customer Portal so a workspace
 * can only move between plans for its kind. Owners only.
 */
export async function changeSubscriptionAction(slug: string, input: CheckoutInput): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = checkoutSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { plan, interval } = parsed.data;
    if (!plansForKind(ctx.workspace.kind).includes(plan)) return fail("This plan isn’t available for this workspace.");

    const row = await getSubscriptionRow(ctx.workspace.id);
    if (!row?.stripeSubscriptionId || !isSubscribed(row)) {
      return fail("There’s no active subscription to change. Choose a plan instead.");
    }
    const stripe = getStripe();
    const prices = checkoutPrices(plan, interval);
    if (!stripe || !prices) return fail(NOT_CONNECTED);

    const seats = prices.seatPriceId ? parsed.data.extraSeats : 0;
    const seatProblem = await checkSeats(ctx, plan, seats);
    if (seatProblem) return seatProblem;

    const subscription = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
    const { planItem, seatItem } = roundpathItems(subscription);
    if (!planItem) throw new Error(`Subscription ${subscription.id} has no RoundPath plan price`);

    const items: Stripe.SubscriptionUpdateParams.Item[] = [];
    if (planItem.price.id !== prices.planPriceId) items.push({ id: planItem.id, price: prices.planPriceId, quantity: 1 });
    if (seatItem && (!prices.seatPriceId || seats === 0)) {
      items.push({ id: seatItem.id, deleted: true });
    } else if (seatItem && prices.seatPriceId && (seatItem.price.id !== prices.seatPriceId || seatItem.quantity !== seats)) {
      items.push({ id: seatItem.id, price: prices.seatPriceId, quantity: seats });
    } else if (!seatItem && prices.seatPriceId && seats > 0) {
      items.push({ price: prices.seatPriceId, quantity: seats });
    }
    if (items.length === 0) return ok(null);

    const updated = await stripe.subscriptions.update(subscription.id, {
      items,
      proration_behavior: "create_prorations",
      metadata: { workspaceId: ctx.workspace.id, plan, interval },
    });
    await applyStripeSubscription(updated, { workspaceId: ctx.workspace.id, actorId: ctx.user.id });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const demoSchema = z.object({
  name: z.string().trim().min(2, "Add your name").max(120, "Use 120 characters or fewer"),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter an email address, like ana@fund.vc")),
  firm: z.string().trim().min(2, "Add your fund or firm").max(120, "Use 120 characters or fewer"),
  aumBand: z
    .union([z.literal(""), z.enum(AUM_BANDS)], "Choose a range from the list")
    .transform((v) => (v === "" ? null : v)),
  message: z
    .string()
    .trim()
    .max(2000, "Keep it under 2,000 characters")
    .transform((v) => (v === "" ? null : v)),
});

export type DemoInput = { name: string; email: string; firm: string; aumBand: string; message: string };

/** Books an Investor Fund demo: saves the request and emails the sales team. Any member. */
export async function requestDemoAction(slug: string, input: DemoInput): Promise<ActionResult<{ email: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "viewer" });
    if (ctx.workspace.kind !== "investor") return fail("Investor Fund is for investor workspaces.");
    const parsed = demoSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const demo = parsed.data;

    await getDb().transaction(async (tx) => {
      const [saved] = await tx
        .insert(demoRequests)
        .values({ workspaceId: ctx.workspace.id, userId: ctx.user.id, ...demo })
        .returning({ id: demoRequests.id });
      await recordAudit(
        {
          workspaceId: ctx.workspace.id,
          actorType: "user",
          actorId: ctx.user.id,
          action: "billing.demo_request",
          targetType: "demo_request",
          targetId: saved?.id,
        },
        tx,
      );
    });

    await enqueueJob("email.send", {
      to: env.SALES_EMAIL,
      replyTo: demo.email,
      subject: `Investor Fund demo request: ${demo.firm}`,
      text: [
        `${demo.name} (${demo.email}) asked for an Investor Fund demo.`,
        [
          `Firm: ${demo.firm}`,
          `Assets under management: ${demo.aumBand ? AUM_BAND_LABEL[demo.aumBand] : "not given"}`,
          `Workspace: ${ctx.workspace.name} (${absoluteUrl(`/w/${ctx.workspace.slug}`, env.APP_URL)})`,
          `Current plan: ${PLANS[ctx.access.plan].name}`,
        ].join("\n"),
        demo.message ? `Message:\n${demo.message}` : "No message.",
        "Reply to this email to reach them.",
      ].join("\n\n"),
    });
    return ok({ email: demo.email });
  } catch (error) {
    return toActionError(error);
  }
}
