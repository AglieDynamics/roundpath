/**
 * The HubSpot responses RoundPath reads, as documented for API version 2026-09. Every response
 * is parsed with one of these before it is used. Pure, so the shapes are unit-tested.
 */
import { z } from "zod";

/** POST /oauth/2026-09/token, for both the authorization-code and the refresh grant. */
export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  /** Seconds until the access token expires (30 minutes today). */
  expires_in: z.number().int().positive(),
  hub_id: z.number().int().positive().optional(),
  scopes: z.array(z.string()).optional(),
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** GET /account-info/2026-09/details */
export const accountDetailsSchema = z.object({
  portalId: z.number().int().positive(),
  uiDomain: z.string().min(1),
  companyCurrency: z.string().min(1),
  additionalCurrencies: z.array(z.string()),
  portalName: z.string().optional(),
});
export type AccountDetails = z.infer<typeof accountDetailsSchema>;

const pipelineStageSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  displayOrder: z.number(),
  archived: z.boolean(),
  /** For deal stages: isClosed ("true" / "false") and probability ("0.0" to "1.0"). */
  metadata: z.record(z.string(), z.string()),
});

/** GET /crm/pipelines/2026-09/deals */
export const pipelinesResponseSchema = z.object({
  results: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string(),
      displayOrder: z.number(),
      archived: z.boolean(),
      stages: z.array(pipelineStageSchema),
    }),
  ),
});
export type PipelinesResponse = z.infer<typeof pipelinesResponseSchema>;

/** A CRM record as HubSpot returns it from create, read, update and search. */
export const crmObjectSchema = z.object({
  id: z.string().min(1),
  properties: z.record(z.string(), z.string().nullable()),
});

/** POST /crm/objects/2026-09/{type}/search */
export const searchResponseSchema = z.object({
  total: z.number().int().nonnegative(),
  results: z.array(crmObjectSchema),
});

const standardErrorSchema = z.object({ message: z.string(), category: z.string().optional() });

/** POST /crm/objects/2026-09/contacts/batch/upsert (200, or 207 with errors). */
export const upsertResponseSchema = z.object({
  status: z.enum(["CANCELED", "COMPLETE", "PENDING", "PROCESSING"]),
  results: z.array(crmObjectSchema.extend({ new: z.boolean() })),
  numErrors: z.number().int().optional(),
  errors: z.array(standardErrorSchema).optional(),
});
export type UpsertResponse = z.infer<typeof upsertResponseSchema>;

/** PUT /crm/objects/2026-09/{from}/{id}/associations/default/{to}/{id} */
export const defaultAssociationResponseSchema = z.object({
  status: z.string(),
  results: z.array(z.object({ from: z.object({ id: z.string() }), to: z.object({ id: z.string() }) })),
});

/**
 * Error bodies. CRM errors carry `category` and `message`; rate limits add `policyName`
 * ("DAILY", "TEN_SECONDLY_ROLLING"); OAuth errors carry `error` / `error_description` (RFC 6749)
 * plus HubSpot's older `status` code such as BAD_REFRESH_TOKEN.
 */
export const errorBodySchema = z.object({
  message: z.string().optional(),
  category: z.string().optional(),
  policyName: z.string().optional(),
  error: z.string().optional(),
  status: z.string().optional(),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** The error body's fields when it parses, or none. Error bodies are only ever diagnostic. */
export function readErrorBody(body: unknown): ErrorBody {
  const parsed = errorBodySchema.safeParse(body);
  return parsed.success ? parsed.data : {};
}
