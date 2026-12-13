import "server-only";
import { Resolver } from "node:dns/promises";
import type { DomainLookup } from "./validation";

/** Per-query DNS timeout, and the most the whole check may take before it counts as unknown. */
const QUERY_TIMEOUT_MS = 2_000;
const OVERALL_TIMEOUT_MS = 3_000;

/** Answers that mean the name has no records (as opposed to DNS failing to answer). */
const NO_RECORDS = new Set(["ENOTFOUND", "ENODATA"]);

function errorCode(reason: unknown): string {
  return reason instanceof Error && "code" in reason && typeof reason.code === "string" ? reason.code : "UNKNOWN";
}

/**
 * Real DNS lookup for a company domain: it resolves when it has an address (A or AAAA) or a
 * mail server (MX). "not_found" only when every query says the name has no records; timeouts
 * and server failures are "unknown", so a slow resolver never blocks a founder.
 */
export async function lookupCompanyDomain(domain: string): Promise<DomainLookup> {
  const resolver = new Resolver({ timeout: QUERY_TIMEOUT_MS, tries: 1 });
  const timer = setTimeout(() => resolver.cancel(), OVERALL_TIMEOUT_MS);
  try {
    const results = await Promise.allSettled([resolver.resolve4(domain), resolver.resolve6(domain), resolver.resolveMx(domain)]);
    if (results.some((r) => r.status === "fulfilled" && r.value.length > 0)) return "resolves";
    const codes = results.map((r) => (r.status === "rejected" ? errorCode(r.reason) : "ENODATA"));
    return codes.every((code) => NO_RECORDS.has(code)) ? "not_found" : "unknown";
  } finally {
    clearTimeout(timer);
  }
}
