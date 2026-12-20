/**
 * Zod field parsers shared by the Raise CRM forms. Form fields arrive as strings; empty
 * optional fields become null. Pure, so the parsing rules are unit-tested.
 */
import { z } from "zod";
import { parseAmount } from "@/lib/format";

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written as YYYY-MM-DD. */
export function isCalendarDay(value: string): boolean {
  const m = ISO_DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function requiredText(max: number, message: string) {
  return z.string().trim().min(1, message).max(max, `Keep it under ${max} characters`);
}

export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .transform((v) => (v === "" ? null : v));
}

export const optionalDay = z
  .string()
  .trim()
  .refine((v) => v === "" || isCalendarDay(v), "Use a date such as 2027-03-31")
  .transform((v) => (v === "" ? null : v));

export const optionalAmount = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const n = parseAmount(v);
    if (n === null || n < 0) {
      ctx.addIssue({ code: "custom", message: "Use an amount such as 250,000 or 250k" });
      return z.NEVER;
    }
    return n;
  });

export const optionalEmail = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v.toLowerCase()))
  .pipe(z.email("Use an email address such as name@fund.com").nullable());

export const optionalWebsite = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`))
  .pipe(z.url("Use a web address such as fund.com").max(300).nullable());

/** Escapes LIKE wildcards so a search term matches literally. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}
