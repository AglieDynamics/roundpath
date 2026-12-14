/**
 * Submission checks for pitch applications, in plain words. Problems the founder can fix
 * (a website that doesn't exist, an email off the company domain) stop the submission;
 * duplicates and out-of-thesis applications are accepted and tagged for the investor.
 * Pure: the caller does the DNS lookup and database reads and passes the results in.
 */
import type { ValidationCheck } from "@/db/schema";
import { date, fileSize, money } from "@/lib/format";
import { COMPANY_STAGE_LABEL, type CompanyStage } from "@/lib/taxonomy";
import { domainsMatch, emailDomain } from "./fields";

/** Outcome of the company-domain DNS lookup. "unknown" means DNS didn't answer in time. */
export type DomainLookup = "resolves" | "not_found" | "unknown";

/** The thesis fields submission checks read. Empty lists and null bounds mean "any". */
export type ThesisCriteria = {
  stages: readonly CompanyStage[];
  sectors: readonly string[];
  countries: readonly string[];
  currency: string;
  roundMin: number | null;
  roundMax: number | null;
};

export type CheckedApplication = {
  domain: string;
  founderEmail: string;
  stage: CompanyStage;
  sectors: readonly string[];
  country: string;
  roundSize: number;
  currency: string;
};

/** A problem that stops the submission, keyed to the field the founder should change. */
export type Blocker = { field: "website" | "founderEmail"; message: string };

export type SubmissionChecks = {
  checks: ValidationCheck[];
  blockers: Blocker[];
  outOfThesis: boolean;
  /** Plain-words notes for the founder about accepted applications (duplicate, outside the thesis). */
  notes: string[];
};

function domainCheck(domain: string, lookup: DomainLookup): { check: ValidationCheck; blocker: Blocker | null } {
  if (lookup === "resolves") {
    return { check: { check: "domain_resolves", ok: true, message: `${domain} resolves` }, blocker: null };
  }
  if (lookup === "not_found") {
    const message = `We couldn’t find a website at ${domain}. Check the address, or use the domain the company’s site runs on.`;
    return { check: { check: "domain_resolves", ok: false, message }, blocker: { field: "website", message } };
  }
  return {
    check: { check: "domain_resolves", ok: false, message: `DNS for ${domain} didn’t answer in time, so it wasn’t confirmed` },
    blocker: null,
  };
}

function emailCheck(
  domain: string,
  founderEmail: string,
  investorName: string,
): { check: ValidationCheck; blocker: Blocker | null } {
  const host = emailDomain(founderEmail);
  if (domainsMatch(domain, host)) {
    return { check: { check: "email_domain", ok: true, message: `Email is on ${host}` }, blocker: null };
  }
  const message = `Use your email at ${domain}, so ${investorName} can tell the application comes from the company.`;
  return {
    check: { check: "email_domain", ok: false, message: `Email is on ${host}, not ${domain}` },
    blocker: { field: "founderEmail", message },
  };
}

function duplicateCheck(domain: string, earlier: { submittedAt: Date } | null): ValidationCheck {
  return earlier
    ? { check: "duplicate", ok: false, message: `${domain} applied before, on ${date(earlier.submittedAt)}` }
    : { check: "duplicate", ok: true, message: "First application from this domain" };
}

/** Each way the application falls outside the thesis, in plain words. Empty when it fits. */
export function thesisMisses(thesis: ThesisCriteria | null, app: CheckedApplication): string[] {
  if (!thesis) return [];
  const misses: string[] = [];
  if (thesis.stages.length > 0 && !thesis.stages.includes(app.stage)) {
    misses.push(`${COMPANY_STAGE_LABEL[app.stage]} is outside the stages this investor backs`);
  }
  if (thesis.sectors.length > 0 && !app.sectors.some((s) => thesis.sectors.includes(s))) {
    misses.push(`${app.sectors.join(", ")} ${app.sectors.length === 1 ? "is" : "are"} outside this investor’s sectors`);
  }
  if (thesis.countries.length > 0 && !thesis.countries.includes(app.country)) {
    misses.push(`${app.country} is outside the countries this investor covers`);
  }
  // Rounds in another currency can't be compared without an exchange rate, so they aren't judged.
  if (app.currency === thesis.currency) {
    const below = thesis.roundMin !== null && app.roundSize < thesis.roundMin;
    const above = thesis.roundMax !== null && app.roundSize > thesis.roundMax;
    if (below || above) {
      misses.push(`A ${money(app.roundSize, app.currency)} round is ${below ? "smaller" : "larger"} than this investor’s range`);
    }
  }
  return misses;
}

/** The thesis check: fits, the ways it misses, or that there was no thesis to compare with. */
export function thesisCheck(thesis: ThesisCriteria | null, misses: readonly string[]): ValidationCheck {
  if (!thesis) return { check: "thesis", ok: true, message: "No thesis set, so nothing to compare" };
  return misses.length === 0
    ? { check: "thesis", ok: true, message: "Fits the thesis" }
    : { check: "thesis", ok: false, message: misses.join("; ") };
}

/**
 * Every check for a submission whose fields already parsed and whose deck was verified as a
 * PDF. The investor sees `checks`; the founder sees `blockers` (fix and resend) or `notes`.
 */
export function runSubmissionChecks(input: {
  app: CheckedApplication;
  deck: { sizeBytes: number };
  lookup: DomainLookup;
  earlier: { submittedAt: Date } | null;
  thesis: ThesisCriteria | null;
  investorName: string;
}): SubmissionChecks {
  const { app } = input;
  const domain = domainCheck(app.domain, input.lookup);
  const email = emailCheck(app.domain, app.founderEmail, input.investorName);
  const misses = thesisMisses(input.thesis, app);
  const checks: ValidationCheck[] = [
    { check: "required_fields", ok: true, message: "Every required field is filled in" },
    { check: "file_type", ok: true, message: `Deck is a PDF (${fileSize(input.deck.sizeBytes)})` },
    domain.check,
    email.check,
    duplicateCheck(app.domain, input.earlier),
    thesisCheck(input.thesis, misses),
  ];
  const blockers = [domain.blocker, email.blocker].filter((b): b is Blocker => b !== null);

  const notes: string[] = [];
  if (input.earlier) {
    notes.push(
      `You applied to ${input.investorName} from ${app.domain} on ${date(input.earlier.submittedAt)}. They’ll see this as a new application next to the earlier one.`,
    );
  }
  if (misses.length > 0) {
    notes.push(`${misses.join(". ")}. ${input.investorName} still receives your application and decides.`);
  }
  return { checks, blockers, outOfThesis: misses.length > 0, notes };
}
