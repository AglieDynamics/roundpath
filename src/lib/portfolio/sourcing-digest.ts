/**
 * The weekly Sourcing digest: which new listings make it in and the email text. Pure, so
 * selection and copy are unit-tested; the job that sends it lives in sourcing-jobs.ts.
 */
import { COMPANY_STAGE_LABEL, type CompanyStage } from "@/lib/taxonomy";
import { rankListings, STRONG_FIT_SCORE, type Fit, type FitListing, type FitThesis } from "./sourcing-score";

export const DIGEST_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

/** ISO 8601 week of a moment in UTC, e.g. "2026-W50"; the digest's dedupe key per week. */
export function isoWeekKey(at: Date): string {
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  // Thursday decides the week's year.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export type DigestListing = FitListing & {
  workspaceId: string;
  name: string;
  oneLiner: string;
  stage: CompanyStage;
  publishedAt: Date | null;
};

/**
 * Listings published in the last seven days that score 70 or more, best first. Listings
 * the investor hid or already has in the pipeline are left out.
 */
export function selectDigestListings<T extends DigestListing>(
  listings: readonly T[],
  thesis: FitThesis,
  countryRegion: Readonly<Record<string, string>>,
  opts: { now: Date; excludedWorkspaceIds: ReadonlySet<string> },
): { listing: T; fit: Fit }[] {
  const since = opts.now.getTime() - DIGEST_WINDOW_DAYS * DAY_MS;
  const fresh = listings.filter((l) => {
    const at = l.publishedAt?.getTime();
    return at !== undefined && at > since && at <= opts.now.getTime() && !opts.excludedWorkspaceIds.has(l.workspaceId);
  });
  return rankListings(fresh, thesis, countryRegion).filter((r) => r.fit.score >= STRONG_FIT_SCORE);
}

export function sourcingDigestEmail(input: {
  workspaceName: string;
  matches: readonly { listing: DigestListing; fit: Fit }[];
  sourcingUrl: string;
}): { subject: string; text: string } {
  const count = input.matches.length;
  const noun = count === 1 ? "startup" : "startups";
  return {
    subject: `${count} new ${noun} ${count === 1 ? "matches" : "match"} your thesis`,
    text: [
      `${count} ${noun} listed on RoundPath this week ${count === 1 ? "scores" : "score"} ${STRONG_FIT_SCORE} or more against the ${input.workspaceName} thesis:`,
      "",
      ...input.matches.map(({ listing, fit }) => {
        const where = [COMPANY_STAGE_LABEL[listing.stage], listing.country].filter(Boolean).join(", ");
        return `- ${listing.name} (${where}), fit ${fit.score}/100: ${listing.oneLiner}`;
      }),
      "",
      `See them in Sourcing: ${input.sourcingUrl}`,
      "",
      "You get this email in weeks with new matches. Turn it off in your thesis on the Sourcing page.",
    ].join("\n"),
  };
}
