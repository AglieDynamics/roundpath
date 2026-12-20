import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { applications } from "@/db/schema";
import { auditAs, type Actor } from "@/lib/api/actor";
import { enqueueJob } from "@/lib/jobs/queue";
import { UploadRejected } from "@/lib/upload-rules";
import { emitWebhookEvent } from "@/lib/webhooks/emit";
import { loadApplicationResource } from "./applications";
import { getCountryData } from "./countries";
import { lockUnusedDeck, verifyDeck } from "./deck-upload";
import { lookupCompanyDomain } from "./dns";
import {
  canonicalCountry,
  checkAnswers,
  consentFields,
  consentProblem,
  readWebsite,
  type ApplicationFields,
  type FormQuestion,
} from "./fields";
import { enqueueScoring } from "./scoring";
import { loadThesisForIntake } from "./thesis";
import { runSubmissionChecks } from "./validation";

/**
 * Creating a pitch application, shared by the hosted form, the embed and the API: answers and
 * consent, the deck, DNS and email checks, duplicates and the thesis. Problems the founder can
 * fix come back as field errors in plain words; accepted applications are scored in the
 * background, confirmed to the founder by email and announced to webhooks.
 */

export type SubmitTarget = {
  workspaceId: string;
  investorName: string;
  questions: readonly FormQuestion[];
} & (
  | {
      channel: "form";
      /** The form's "share the deck scorecard with the founder" setting as the founder submits: what its consent text told them. */
      sharesScorecard: boolean;
    }
  /** The investor's own form: RoundPath's consent text wasn't shown, so the founder isn't sent the scorecard. */
  | { channel: "api" }
);

export type SubmitRequest = {
  fields: ApplicationFields;
  deckFileId: string;
  consentedFields: string[];
  consentedAt: Date;
  externalRef: string | null;
};

export type SubmitOutcome =
  | { ok: true; applicationId: string; notes: string[] }
  | { ok: false; message: string; fieldErrors: Record<string, string> };

const CHECK_FIELDS = "Some answers need changes. Check the highlighted fields.";

function rejected(fieldErrors: Record<string, string>, message = CHECK_FIELDS): SubmitOutcome {
  return { ok: false, message, fieldErrors };
}

export async function submitApplication(target: SubmitTarget, request: SubmitRequest, actor: Actor): Promise<SubmitOutcome> {
  const { fields } = request;
  const { answers, fieldErrors } = checkAnswers(target.questions, fields.answers);
  const consent = consentProblem(target.channel, target.questions, answers, request.consentedFields);
  if (consent) fieldErrors.consent = consent;
  const site = readWebsite(fields.website);
  if (!site) fieldErrors.website = "Enter the company website, like acme.com";
  if (Object.keys(fieldErrors).length > 0 || !site) return rejected(fieldErrors);

  let deck: { sizeBytes: number };
  try {
    deck = await verifyDeck(target.workspaceId, request.deckFileId);
  } catch (error) {
    if (error instanceof UploadRejected) return rejected({ deck: error.message }, error.message);
    throw error;
  }

  const db = getDb();
  const [{ countries }, lookup, thesis, [earlier]] = await Promise.all([
    getCountryData(),
    lookupCompanyDomain(site.domain),
    loadThesisForIntake(target.workspaceId),
    db
      .select({ id: applications.id, submittedAt: applications.submittedAt })
      .from(applications)
      .where(and(eq(applications.workspaceId, target.workspaceId), eq(applications.domain, site.domain)))
      .orderBy(desc(applications.submittedAt))
      .limit(1),
  ]);
  const country = canonicalCountry(fields.country, countries);
  const checked = runSubmissionChecks({
    app: { ...fields, country, domain: site.domain },
    deck,
    lookup,
    earlier: earlier ?? null,
    thesis,
    investorName: target.investorName,
  });
  if (checked.blockers.length > 0) {
    return rejected(Object.fromEntries(checked.blockers.map((b) => [b.field, b.message])));
  }

  let applicationId: string;
  try {
    applicationId = await db.transaction(async (tx) => {
      await lockUnusedDeck(tx, target.workspaceId, request.deckFileId);
      const [row] = await tx
        .insert(applications)
        .values({
          workspaceId: target.workspaceId,
          channel: target.channel,
          companyName: fields.companyName,
          website: site.website,
          domain: site.domain,
          founderName: fields.founderName,
          founderEmail: fields.founderEmail,
          stage: fields.stage,
          sectors: fields.sectors,
          country,
          roundSize: fields.roundSize,
          currency: fields.currency,
          oneLiner: fields.oneLiner,
          answers,
          deckFileId: request.deckFileId,
          consentedFields: request.consentedFields,
          consentedAt: request.consentedAt,
          validation: checked.checks,
          outOfThesis: checked.outOfThesis,
          duplicateOfId: earlier?.id ?? null,
          scorecardToFounder: target.channel === "form" && target.sharesScorecard,
          externalRef: request.externalRef,
        })
        .returning({ id: applications.id });
      if (!row) throw new Error("Application insert returned no row");
      await auditAs(
        actor,
        {
          workspaceId: target.workspaceId,
          action: "application.submit",
          targetType: "application",
          targetId: row.id,
          meta: { channel: target.channel, outOfThesis: checked.outOfThesis, duplicate: Boolean(earlier) },
        },
        tx,
      );
      return row.id;
    });
  } catch (error) {
    if (error instanceof UploadRejected) return rejected({ deck: error.message }, error.message);
    throw error;
  }

  await enqueueScoring(applicationId);
  await sendConfirmation(target, fields, checked.notes);
  // Checks run while the founder waits, so the application is validated as soon as it exists.
  const resource = await loadApplicationResource(target.workspaceId, applicationId);
  if (resource) {
    await emitWebhookEvent(target.workspaceId, "application.submitted", { application: resource });
    await emitWebhookEvent(target.workspaceId, "application.validated", { application: resource });
  }
  return { ok: true, applicationId, notes: checked.notes };
}

async function sendConfirmation(target: SubmitTarget, fields: ApplicationFields, notes: readonly string[]): Promise<void> {
  const shared = consentFields(target.questions).map((f) => `- ${f.label}`);
  const text = [
    `Hi ${fields.founderName},`,
    "",
    `${target.investorName} received your application for ${fields.companyName}.`,
    "",
    ...(notes.length > 0 ? [...notes, ""] : []),
    `What ${target.investorName} receives:`,
    ...shared,
    "",
    `${target.investorName} also gets a fit score against their thesis and a scorecard of your deck. Your deck and the scorecard stay private to ${target.investorName}: they are never added to the RoundPath directory or used to train models.`,
    "",
    `${target.investorName} reviews every application and replies by email.`,
    "",
    `RoundPath, on behalf of ${target.investorName}`,
  ].join("\n");
  await enqueueJob("email.send", { to: fields.founderEmail, subject: `Your application to ${target.investorName}`, text });
}
