/** The id Next.js gives a server error, which matches the server log; null for other thrown values. */
export function errorDigest(error: unknown): string | null {
  return error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
}
