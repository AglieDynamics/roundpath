import "server-only";
import { z } from "zod";

const optional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  DATABASE_URL: z.string().min(1),

  BETTER_AUTH_SECRET: z.string().min(32),
  /** 32 random bytes, base64. Encrypts secrets at rest: webhook signing secrets and connected-account tokens. */
  APP_ENCRYPTION_KEY: z.string().min(40),
  CRON_SECRET: z.string().min(16),

  S3_ENDPOINT: optional,
  S3_REGION: z.string().default("eu-central-1"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  SMTP_URL: z.string().min(1),
  EMAIL_FROM: z.string().min(3),
  SALES_EMAIL: z.email(),

  /** Billing is configured once these are set; until then paid upgrades are unavailable. */
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
  STRIPE_PRICE_FOUNDER_PRO_MONTH: optional,
  STRIPE_PRICE_FOUNDER_PRO_YEAR: optional,
  STRIPE_PRICE_INVESTOR_PRO_MONTH: optional,
  STRIPE_PRICE_INVESTOR_PRO_YEAR: optional,
  STRIPE_PRICE_INVESTOR_FUND_MONTH: optional,
  STRIPE_PRICE_INVESTOR_FUND_YEAR: optional,
  STRIPE_PRICE_INVESTOR_FUND_SEAT_MONTH: optional,
  STRIPE_PRICE_INVESTOR_FUND_SEAT_YEAR: optional,

  /** Optional locally: the Anthropic SDK also reads an `ant auth login` profile. */
  ANTHROPIC_API_KEY: optional,
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),

  /**
   * Google: "Sign in with Google" and Gmail outreach sync. Microsoft: "Sign in with
   * Microsoft" and Outlook outreach sync (tenant "common" accepts work and personal
   * accounts). HubSpot: deal sync for investor workspaces. Each feature appears only once
   * its pair is set.
   */
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  MICROSOFT_CLIENT_ID: optional,
  MICROSOFT_CLIENT_SECRET: optional,
  MICROSOFT_TENANT_ID: z.string().default("common"),
  HUBSPOT_CLIENT_ID: optional,
  HUBSPOT_CLIENT_SECRET: optional,
});

export type Env = z.infer<typeof schema>;
type Key = keyof Env;

const cache = new Map<Key, unknown>();

/**
 * Validates one variable the first time it is read, so each feature needs only its own
 * configuration (the landing page runs without storage or Stripe, for example).
 */
function read<K extends Key>(key: K): Env[K] {
  if (!cache.has(key)) {
    const parsed = schema.shape[key].safeParse(process.env[key]);
    if (!parsed.success) {
      throw new Error(`Environment variable ${key} is missing or invalid. See .env.example.`);
    }
    cache.set(key, parsed.data);
  }
  return cache.get(key) as Env[K];
}

/** Validated server environment, read lazily per variable. */
export const env: Env = new Proxy({} as Env, {
  get: (_target, key) => (typeof key === "string" && key in schema.shape ? read(key as Key) : undefined),
});
