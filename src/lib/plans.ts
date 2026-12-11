/**
 * Plan catalogue from the product specification. Prices are placeholders for testing,
 * in EUR excluding VAT; annual plans give two months free. Safe for client and server.
 */

export type PlanId = "free" | "founder_pro" | "investor_pro" | "investor_fund";
export type Audience = "founders" | "investors" | "everyone";

export type PlanDefinition = {
  id: PlanId;
  name: string;
  audience: Audience;
  forWhom: string;
  monthly: number;
  /** Included seats; extra seats are billed only on Investor Fund. */
  seats: number | null;
  extraSeatMonthly?: number;
  trial: "none" | "14_days" | "demo";
  features: string[];
};

export const ANNUAL_MONTHS_CHARGED = 10;

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    audience: "everyone",
    forWhom: "Anyone",
    monthly: 0,
    seats: 1,
    trial: "none",
    features: [
      "Directory of 18,554 investors",
      "Match: your top 30 investors",
      "Shortlist of 25",
      "Evaluate Snapshot",
      "Sourcing: top 3 matches",
    ],
  },
  founder_pro: {
    id: "founder_pro",
    name: "Founder Pro",
    audience: "founders",
    forWhom: "One founder or team",
    monthly: 49,
    seats: null,
    trial: "14_days",
    features: [
      "Raise CRM with an unlimited investor pipeline",
      "Tracked deck links with page-by-page views",
      "Outreach log, tasks and reminders",
      "Data room up to 2 GB",
      "Evaluate Pro included every month",
    ],
  },
  investor_pro: {
    id: "investor_pro",
    name: "Investor Pro",
    audience: "investors",
    forWhom: "Angel or syndicate lead",
    monthly: 79,
    seats: 1,
    trial: "14_days",
    features: [
      "Deal pipeline with diligence checklists",
      "Up to 50 positions with mark history",
      "Founder monthly updates and KPI dashboard",
      "Evaluate Pro on inbound decks",
      "Hosted pitch form",
    ],
  },
  investor_fund: {
    id: "investor_fund",
    name: "Investor Fund",
    audience: "investors",
    forWhom: "VC or family office team",
    monthly: 390,
    seats: 5,
    extraSeatMonthly: 59,
    trial: "demo",
    features: [
      "Everything in Investor Pro",
      "Unlimited positions, several funds and vehicles",
      "LP reporting and LP portal",
      "Roles and audit trail",
      "Pitch-intake API, webhooks and embeddable form",
    ],
  },
};

/** Premium evaluation, bought per order on any plan. Price by company stage. */
export const PREMIUM_REVIEW_PRICES = [
  { stage: "Pre-seed", price: 1500 },
  { stage: "Seed", price: 2500 },
  { stage: "Series A and later", price: 3500 },
] as const;

export const TRIAL_DAYS = 14;
export const READ_ONLY_DAYS_AFTER_DOWNGRADE = 90;

export function annualPrice(plan: PlanDefinition): number {
  return plan.monthly * ANNUAL_MONTHS_CHARGED;
}
