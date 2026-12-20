/**
 * Zod schemas for the LP forms: LPs and commitments, calls and distributions, templates,
 * report generation, co-invest offers and soft commitments. Form fields arrive as strings;
 * empty optional fields become null. Schemas that compare with today take it as an argument,
 * so they stay pure and testable. Ids are only checked for shape here: the actions verify
 * each one belongs to the workspace.
 */
import { z } from "zod";
import { isIsoDate } from "@/lib/portfolio/metrics-calendar";
import { currencySchema, optionalNumber, requiredNumber, requiredPastDay } from "@/lib/portfolio/positions-input";
import { optionalText, requiredText } from "@/lib/raise/input";
import { LP_FLOW_KINDS } from "./capital-account";
import { parsePeriod, periodStarted } from "./periods";
import { LP_KINDS } from "./rules";
import { REPORT_KINDS, TEMPLATE_MAX_LENGTH, unknownPlaceholders } from "./template";

const DATE_HINT = "Pick a date";

const requiredEmail = z
  .string()
  .trim()
  .min(1, "Add their email address")
  .max(254, "That email address is too long")
  .transform((v) => v.toLowerCase())
  .pipe(z.email("Use an email address such as name@fund.com"));

const optionalDay = z
  .string()
  .trim()
  .refine((d) => d === "" || isIsoDate(d), DATE_HINT)
  .transform((d) => (d === "" ? null : d));

// ---------- LPs and commitments ----------

export const lpInputSchema = z.object({
  name: requiredText(160, "Add the LP’s name"),
  email: requiredEmail,
  kind: z.string().pipe(z.enum(LP_KINDS, "Pick a kind")),
});
export type LpInput = z.infer<typeof lpInputSchema>;

export function commitmentInputSchema(today: string) {
  return z.object({
    vehicleId: z.uuid("Pick a vehicle"),
    amount: requiredNumber("Enter the commitment", { positive: true }),
    committedOn: requiredPastDay(today),
  });
}
export type CommitmentInput = z.infer<ReturnType<typeof commitmentInputSchema>>;

// ---------- calls and distributions ----------

/**
 * A call or distribution across one or more LPs: one ledger row per LP with an amount above
 * zero. Pending flows carry the notice date and a due (or payment) date on or after it;
 * flows recorded as already received or paid carry the date they settled.
 */
export function flowInputSchema(today: string) {
  return z
    .object({
      vehicleId: z.uuid("Pick a vehicle"),
      kind: z.string().pipe(z.enum(LP_FLOW_KINDS, "Pick a kind")),
      settled: z.boolean(),
      flowDate: requiredPastDay(today),
      dueDate: optionalDay,
      note: optionalText(300),
      sendNotices: z.boolean(),
      allocations: z
        .array(z.object({ lpId: z.uuid("Pick an LP"), amount: optionalNumber() }))
        .min(1, "Add at least one LP")
        .max(500, "Record at most 500 LPs at once"),
    })
    .superRefine((input, ctx) => {
      if (!input.settled && input.dueDate == null) {
        ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Add the date payment is due" });
      }
      if (!input.settled && input.dueDate != null && input.dueDate < input.flowDate) {
        ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Pick a date on or after the notice date" });
      }
      const seen = new Set<string>();
      input.allocations.forEach((a, i) => {
        if (seen.has(a.lpId)) ctx.addIssue({ code: "custom", path: ["allocations", i, "lpId"], message: "This LP is listed twice" });
        seen.add(a.lpId);
      });
      if (!input.allocations.some((a) => a.amount != null && a.amount > 0)) {
        ctx.addIssue({ code: "custom", path: ["allocations"], message: "Enter an amount for at least one LP" });
      }
    })
    .transform((input) => ({
      ...input,
      dueDate: input.settled ? null : input.dueDate,
      allocations: input.allocations.flatMap((a) => (a.amount != null && a.amount > 0 ? [{ lpId: a.lpId, amount: a.amount }] : [])),
    }));
}
export type FlowInput = z.infer<ReturnType<typeof flowInputSchema>>;

export function settleInputSchema(today: string) {
  return z.object({ settledOn: requiredPastDay(today) });
}

// ---------- templates and reports ----------

export const templateInputSchema = z
  .object({
    kind: z.string().pipe(z.enum(REPORT_KINDS, "Pick a template")),
    body: z
      .string()
      .trim()
      .min(1, "Write the template, or restore the default")
      .max(TEMPLATE_MAX_LENGTH, `Keep it under ${TEMPLATE_MAX_LENGTH.toLocaleString("en-GB")} characters`),
  })
  .superRefine((input, ctx) => {
    const unknown = unknownPlaceholders(input.kind, input.body);
    if (unknown.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["body"],
        message: `Not a placeholder for this template: ${unknown.map((name) => `{{${name}}}`).join(", ")}`,
      });
    }
  });
export type TemplateInput = z.infer<typeof templateInputSchema>;

export function generateInputSchema(today: string) {
  return z.object({
    vehicleId: z.uuid("Pick a vehicle"),
    period: z
      .string()
      .refine((p) => parsePeriod(p) != null, "Pick a quarter")
      .refine((p) => {
        const period = parsePeriod(p);
        return period != null && periodStarted(period, today);
      }, "Pick a quarter that has started"),
  });
}

// ---------- co-invest ----------

export function offerInputSchema(today: string) {
  return z
    .object({
      dealId: z.uuid("Pick a deal"),
      title: requiredText(160, "Give the offer a title"),
      summary: requiredText(4000, "Summarise the deal for the people you invite"),
      allocation: optionalNumber({ positive: true }),
      minimumTicket: optionalNumber({ positive: true }),
      currency: currencySchema,
      deadline: optionalDay.refine((d) => d == null || d >= today, "Pick today or a later date"),
    })
    .superRefine((input, ctx) => {
      if (input.allocation != null && input.minimumTicket != null && input.minimumTicket > input.allocation) {
        ctx.addIssue({ code: "custom", path: ["minimumTicket"], message: "The minimum ticket is larger than the allocation" });
      }
    });
}
export type OfferInput = z.infer<ReturnType<typeof offerInputSchema>>;

export type Recipient = { name: string; email: string };

const LINE = /^(?:(.+?)\s*<\s*([^<>\s]+)\s*>|([^<>\s,;]+))$/;
const emailCheck = z.email();

/**
 * People to invite, one per line: "Name <name@fund.com>" or just "name@fund.com" (the name is
 * then the part before the @). Returns the recipients, or the lines that couldn't be read.
 */
export function parseRecipients(text: string): { ok: true; recipients: Recipient[] } | { ok: false; invalid: string[] } {
  const recipients = new Map<string, Recipient>();
  const invalid: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const m = LINE.exec(line);
    const email = (m?.[2] ?? m?.[3] ?? "").toLowerCase();
    if (!m || !emailCheck.safeParse(email).success || email.length > 254) {
      invalid.push(line);
      continue;
    }
    const name = (m[1]?.trim() || email.split("@")[0]!).slice(0, 160);
    if (!recipients.has(email)) recipients.set(email, { name, email });
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, recipients: [...recipients.values()] };
}

export const MAX_INVITEES_PER_SEND = 100;

export const inviteesInputSchema = z.object({
  lpIds: z.array(z.uuid()).max(MAX_INVITEES_PER_SEND, `Invite at most ${MAX_INVITEES_PER_SEND} people at once`),
  others: z.string().max(20_000, "That list is too long"),
});

export const softCommitInputSchema = z.object({
  amount: requiredNumber("Enter the amount you’d like to invest", { positive: true }),
  note: optionalText(1000),
});

export const declineInputSchema = z.object({ note: optionalText(1000) });
