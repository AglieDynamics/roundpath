import "server-only";
import { env } from "@/lib/env";
import { deriveOutcomeKey, type OutcomeKey } from "./keys";

let derived: OutcomeKey | null = null;

/** This deployment's outcome key, derived once from APP_ENCRYPTION_KEY. */
export function outcomeKey(): OutcomeKey {
  derived ??= deriveOutcomeKey(env.APP_ENCRYPTION_KEY);
  return derived;
}
