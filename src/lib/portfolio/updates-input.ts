/**
 * The founder update form's schema. Fields arrive as strings; empty optional figures become
 * null. Takes today's date so the allowed months stay pure and testable.
 */
import { z } from "zod";
import { optionalText } from "@/lib/raise/input";
import { currencySchema, optionalNumber } from "./positions-input";
import { ASKS_MAX, HIGHLIGHTS_MAX, isPeriod, periodChoices } from "./updates-rules";

export function updateInputSchema(today: string) {
  const choices = periodChoices(today);
  return z.object({
    period: z
      .string()
      .trim()
      .refine(isPeriod, "Pick a month")
      .refine((p) => choices.includes(p), "Pick a month from the last two years"),
    currency: currencySchema,
    mrr: optionalNumber(),
    burn: optionalNumber({ minMessage: "Enter zero if you’re not burning cash" }),
    cash: optionalNumber(),
    runwayMonths: optionalNumber({ max: 600, maxMessage: "Enter runway in months" }),
    headcount: optionalNumber({ max: 1_000_000, integer: true }),
    highlights: optionalText(HIGHLIGHTS_MAX),
    asks: optionalText(ASKS_MAX),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Enter your email, like name@company.com").max(254, "Use a shorter email")),
  });
}
export type UpdateInput = z.infer<ReturnType<typeof updateInputSchema>>;
