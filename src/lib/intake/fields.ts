/**
 * The fields of a pitch application, shared by the hosted form, the embed and the API:
 * what the founder fills in, what they consent to share, and how websites and emails are
 * read. Pure: safe for client, server and tests.
 */
import { z } from "zod";
import { COMPANY_STAGES, CURRENCIES, SECTORS } from "@/lib/taxonomy";

export const COMPANY_NAME_MAX = 120;
export const PERSON_NAME_MAX = 120;
export const ONE_LINER_MIN = 10;
export const ONE_LINER_MAX = 200;
export const ANSWER_MAX = 2000;
export const MAX_SECTORS = 3;
export const COUNTRY_MAX = 80;
/** Largest round the form accepts, in major units. */
export const ROUND_SIZE_MAX = 1e12;

/** Every application carries these, in the order the founder sees them. */
export const BASE_FIELDS = [
  { key: "companyName", label: "Company name" },
  { key: "website", label: "Company website" },
  { key: "founderName", label: "Your name" },
  { key: "founderEmail", label: "Your work email" },
  { key: "stage", label: "Stage" },
  { key: "sectors", label: "Sectors" },
  { key: "country", label: "Country" },
  { key: "roundSize", label: "Round size and currency" },
  { key: "oneLiner", label: "One-line description" },
  { key: "deck", label: "Pitch deck (PDF)" },
] as const;

export type BaseFieldKey = (typeof BASE_FIELDS)[number]["key"];

/** An optional question the investor adds to their form. */
export type FormQuestion = { id: string; label: string; required: boolean };

export type ConsentField = { key: string; label: string };

export const answerKey = (questionId: string) => `answers.${questionId}`;

/** Exactly what the investor receives, for the consent block and the stored consent. */
export function consentFields(questions: readonly FormQuestion[]): ConsentField[] {
  return [...BASE_FIELDS, ...questions.map((q) => ({ key: answerKey(q.id), label: q.label }))];
}

/** True when two consent lists name the same fields, in any order. */
export function sameFieldSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  return left.size === a.length && a.length === b.length && b.every((key) => left.has(key));
}

// ---------- websites and emails ----------

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Reads a company website as typed ("acme.com", "https://www.acme.com/about") into its
 * canonical origin and bare domain. Null for anything that isn't a public host name:
 * IP addresses, single-label hosts and non-web schemes are refused.
 */
export function readWebsite(input: string): { website: string; domain: string } | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    // Not parseable as a URL at all.
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.length > 253 || host.startsWith("[")) return null;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((label) => HOST_LABEL.test(label))) return null;
  // The last label is a top-level domain: never all digits (that would be an IPv4 address).
  if (/^\d+$/.test(labels.at(-1) ?? "")) return null;
  return { website: `${url.protocol}//${host}`, domain: host.replace(/^www\./, "") };
}

/** The part of an email address after the @, lower-cased. */
export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase();
}

/**
 * The founder's email belongs to the company when its domain is the company domain or one
 * side is a subdomain of the other (ana@eu.acme.com for acme.com, or ana@acme.com for
 * app.acme.com).
 */
export function domainsMatch(companyDomain: string, emailHost: string): boolean {
  const a = companyDomain.toLowerCase();
  const b = emailHost.toLowerCase();
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

// ---------- the application ----------

const unique = (values: readonly string[]) => new Set(values).size === values.length;

/**
 * An application's fields after parsing, as the form and the API both submit them. The round
 * size is a number here: the form parses what the founder typed ("1.5m") before this runs.
 */
export const applicationFieldsSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, "Enter the company name")
    .max(COMPANY_NAME_MAX, `Keep the company name under ${COMPANY_NAME_MAX} characters`),
  website: z
    .string()
    .trim()
    .min(1, "Enter the company website")
    .max(300, "Use the company’s main address, like acme.com")
    .refine((value) => readWebsite(value) !== null, "Enter the company website, like acme.com"),
  founderName: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(PERSON_NAME_MAX, `Keep your name under ${PERSON_NAME_MAX} characters`),
  founderEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter your work email, like ana@acme.com").max(254, "Use a shorter email address")),
  stage: z.enum(COMPANY_STAGES, "Choose the company’s stage"),
  sectors: z
    .array(z.enum(SECTORS, "Choose sectors from the list"))
    .min(1, "Choose at least one sector")
    .max(MAX_SECTORS, `Choose up to ${MAX_SECTORS} sectors`)
    .refine(unique, "Choose each sector once"),
  country: z.string().trim().min(2, "Enter the country the company is based in").max(COUNTRY_MAX, "Use the country’s name"),
  roundSize: z
    .number("Enter the round size, like 1.5m")
    .positive("Enter the round size, like 1.5m")
    .max(ROUND_SIZE_MAX, "Enter the round size in full, like 1.5m"),
  currency: z.enum(CURRENCIES, "Choose a currency"),
  oneLiner: z
    .string()
    .trim()
    .min(ONE_LINER_MIN, "Describe the company in one sentence")
    .max(ONE_LINER_MAX, `Keep it under ${ONE_LINER_MAX} characters`),
  answers: z.record(z.string().max(64), z.string().trim().max(ANSWER_MAX, `Keep each answer under ${ANSWER_MAX} characters`)).default({}),
});

export type ApplicationFields = z.output<typeof applicationFieldsSchema>;

/**
 * Checks answers against the form's questions: every required question answered, no answers
 * to questions the form doesn't ask. Errors are keyed `answers.<id>` to sit beside the field.
 */
export function checkAnswers(
  questions: readonly FormQuestion[],
  answers: Readonly<Record<string, string>>,
): { answers: Record<string, string>; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const known = new Set(questions.map((q) => q.id));
  for (const id of Object.keys(answers)) {
    if (!known.has(id)) fieldErrors[answerKey(id)] = "This form doesn’t ask that question";
  }
  const kept: Record<string, string> = {};
  for (const q of questions) {
    const value = answers[q.id]?.trim() ?? "";
    if (value) kept[q.id] = value;
    else if (q.required) fieldErrors[answerKey(q.id)] = "Answer this question";
  }
  return { answers: kept, fieldErrors };
}

/** Matches a typed country to the directory's spelling, so thesis countries compare exactly. */
export function canonicalCountry(input: string, known: readonly string[]): string {
  const typed = input.trim();
  return known.find((c) => c.toLowerCase() === typed.toLowerCase()) ?? typed;
}

/**
 * What's wrong with a submission's consent, or null. The hosted form stores exactly the list
 * the founder saw; an API submission must name every field it sends and nothing the form lacks.
 */
export function consentProblem(
  channel: "form" | "api",
  questions: readonly FormQuestion[],
  answers: Readonly<Record<string, string>>,
  consented: readonly string[],
): string | null {
  const offered = consentFields(questions).map((f) => f.key);
  if (channel === "form") {
    return sameFieldSet(consented, offered)
      ? null
      : "The form changed while you were filling it in. Check the fields you share and agree again.";
  }
  const unknown = consented.filter((key) => !offered.includes(key));
  if (unknown.length > 0) return `Consent names fields this form doesn’t have: ${unknown.join(", ")}.`;
  const sent = [...BASE_FIELDS.map((f) => f.key), ...Object.keys(answers).map(answerKey)];
  const missing = sent.filter((key) => !consented.includes(key));
  return missing.length > 0 ? `Consent must cover every field you send. Missing: ${missing.join(", ")}.` : null;
}
