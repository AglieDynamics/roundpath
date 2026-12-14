"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult, type FieldErrors } from "@/lib/action-result";
import { hitRateLimit } from "@/lib/api/rate-limit";
import { parseAmount } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { deckUploadTokenValid } from "@/lib/intake/deck-upload";
import { applicationFieldsSchema, checkAnswers } from "@/lib/intake/fields";
import { findPublicForm } from "@/lib/intake/forms";
import { submitApplication } from "@/lib/intake/submit";

/**
 * The public pitch form's submission. No session: the form slug identifies the investor, the
 * deck upload token proves this browser uploaded the deck, and submissions are rate-limited per
 * connection and per form. Field problems come back keyed by field, in plain words.
 */

const HOUR_MS = 3_600_000;
const SUBMITS_PER_CONNECTION_PER_HOUR = 10;
const SUBMITS_PER_FORM_PER_HOUR = 200;

const UNAVAILABLE = "This form isn’t taking applications any more. Check with the investor who shared the link.";
const CHECK_FIELDS = "Some answers need changes. Check the highlighted fields.";

/** What the browser sends. Lengths are generous here; the shared field rules give the plain-words limits. */
const applyInputSchema = z.object({
  companyName: z.string().max(1000),
  website: z.string().max(1000),
  founderName: z.string().max(1000),
  founderEmail: z.string().max(1000),
  stage: z.string().max(40),
  sectors: z.array(z.string().max(80)).max(20),
  country: z.string().max(1000),
  roundSize: z.string().max(100),
  currency: z.string().max(10),
  oneLiner: z.string().max(5000),
  answers: z.record(z.string().max(64), z.string().max(20_000)),
  deck: z.object({ fileId: z.uuid(), token: z.string().regex(/^[0-9a-f]{64}$/) }).nullable(),
  consentedFields: z.array(z.string().max(80)).max(60),
  consent: z.boolean(),
});

export type ApplyInput = z.input<typeof applyInputSchema>;
export type ApplyResult = { notes: string[]; email: string };

export async function submitApplicationAction(slug: string, input: ApplyInput): Promise<ActionResult<ApplyResult>> {
  try {
    const h = await headers();
    const ip = clientIp(h) ?? "unknown";
    const userAgent = h.get("user-agent");

    const form = await findPublicForm(slug);
    if (!form) return fail(UNAVAILABLE);

    const perConnection = await hitRateLimit(`apply.submit:${form.workspaceId}:${ip}`, SUBMITS_PER_CONNECTION_PER_HOUR, HOUR_MS);
    if (!perConnection.allowed) return fail("Too many applications from this connection. Try again in an hour.");
    const perForm = await hitRateLimit(`apply.submit:${form.workspaceId}`, SUBMITS_PER_FORM_PER_HOUR, HOUR_MS);
    if (!perForm.allowed) return fail("This form is taking a lot of applications right now. Try again in an hour.");

    const parsedInput = applyInputSchema.safeParse(input);
    if (!parsedInput.success) return fail("Part of the form didn’t come through. Refresh the page and try again.");
    const { deck, consent, consentedFields, roundSize: roundSizeText, ...rest } = parsedInput.data;

    const fieldErrors: FieldErrors = {};
    const roundSize = parseAmount(roundSizeText);
    const fields = applicationFieldsSchema.safeParse({ ...rest, roundSize: roundSize ?? Number.NaN });
    if (!fields.success) Object.assign(fieldErrors, zodFieldErrors(fields.error));
    // Unanswered questions are reported with the other fields, so the founder sees every problem at once.
    Object.assign(fieldErrors, checkAnswers(form.questions, rest.answers).fieldErrors);
    if (roundSize === null) fieldErrors.roundSize = "Enter the round size, like 1.5m";
    if (!deck) fieldErrors.deck = "Upload your deck as a PDF";
    else if (!deckUploadTokenValid(form.workspaceId, deck.fileId, deck.token)) fieldErrors.deck = "Upload your deck again";
    if (!consent) fieldErrors.consent = "Agree to share these details to send your application";
    if (!fields.success || !deck || Object.keys(fieldErrors).length > 0) return fail(CHECK_FIELDS, fieldErrors);

    const outcome = await submitApplication(
      {
        workspaceId: form.workspaceId,
        investorName: form.investorName,
        questions: form.questions,
        channel: "form",
        sharesScorecard: form.sharesScorecard,
      },
      { fields: fields.data, deckFileId: deck.fileId, consentedFields, consentedAt: new Date(), externalRef: null },
      { actorType: "public", actorId: null, ip: clientIp(h), userAgent },
    );
    if (!outcome.ok) return fail(outcome.message, outcome.fieldErrors);
    return ok({ notes: outcome.notes, email: fields.data.founderEmail });
  } catch (error) {
    return toActionError(error);
  }
}
