import "server-only";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type {
  BetaMessage,
  BetaOutputConfig,
  BetaRequestDocumentBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { z } from "zod";
import type { CitedClaim, EvaluationInputs } from "@/db/schema/evaluation";
import { env } from "@/lib/env";
import { parseClaimsRegister, type RegisterClaim, type SourceDocument, type UnreadFile } from "./claims";
import type { Financials, InputStage } from "./engine";
import type { TextBlock } from "./extract/types";
import {
  intakeOutputSchema,
  scoringOutputSchema,
  toExtractedFigures,
  toScoringResult,
  type ExtractedFigures,
  type FigureSources,
  type ScoringResult,
} from "./model-output";
import { CLAIMS_SYSTEM_PROMPT, INTAKE_SYSTEM_PROMPT, SCORING_SYSTEM_PROMPT, claimsRequest, intakeBrief, scoringBrief } from "./prompts";
import type { CallStep, CallUsage } from "./usage";

/*
 * The Claude calls behind an evaluation. Citations and structured outputs can't share a
 * request, so reading and judging are separate calls:
 *   1. readClaims: the documents with citations on, answered as a claims register whose
 *      file and place come from the API's citations (PDF pages; for Excel and Word, sent as
 *      custom-content documents of one block per row or paragraph, the cited blocks);
 *   2. scoreRound (and extractFigures when the order has no figures): structured answers
 *      that refer to the register by claim id, validated with Zod before use.
 * Every call streams (long documents, large answers), uses adaptive thinking, and opts into
 * server-side fallback when the model declines. Credentials: ANTHROPIC_API_KEY when set,
 * otherwise the SDK's credential chain (an `ant auth login` profile).
 */

const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MAX_OUTPUT_TOKENS = 64_000;
/** Reading and copying figures is extraction; judging the round needs the deeper setting. */
const READ_EFFORT: BetaOutputConfig["effort"] = "medium";
const SCORE_EFFORT: BetaOutputConfig["effort"] = "high";
/** A structured answer that is cut off or fails validation is asked for once more. */
const STRUCTURED_ATTEMPTS = 2;
/**
 * Requests are capped at 32 MB and base64 grows PDFs by a third, so PDFs are sent inline up
 * to 20 MB in total; larger ones go through the Files API.
 */
const INLINE_BYTES = 20 * 1024 ** 2;
/** Uploaded copies are deleted after the draft; the expiry is the backstop. */
const UPLOAD_EXPIRY_SECONDS = 3600;

let client: Anthropic | undefined;

function anthropic(): Anthropic {
  const apiKey = env.ANTHROPIC_API_KEY;
  client ??= new Anthropic(apiKey ? { apiKey } : undefined);
  return client;
}

/** Claude declined to read or judge the material, after any fallback model. */
export class ReaderDeclined extends Error {
  constructor(readonly category: string | null) {
    super(`Claude declined the request${category ? ` (${category})` : ""}`);
    this.name = "ReaderDeclined";
  }
}

/** The answer was cut off or did not match the schema, even after a second attempt. */
export class ReaderOutputInvalid extends Error {
  constructor(readonly step: CallStep, detail: string) {
    super(`Claude's ${step} answer was unusable: ${detail}`);
    this.name = "ReaderOutputInvalid";
  }
}

/** The material is larger than the model's context window. */
export class MaterialTooLarge extends Error {
  constructor() {
    super("The material exceeds the model's context window");
    this.name = "MaterialTooLarge";
  }
}

/**
 * A readable file: a PDF as it is, CSV as plain text, or an Excel or Word file as text blocks
 * (see ./extract) with a note on their layout for the document's uncited context.
 */
export type MaterialFile = { fileId: string; fileName: string } & (
  | { kind: "pdf"; bytes: Buffer }
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly TextBlock[]; context: string }
);
export type PreparedDocument = SourceDocument & { block: BetaRequestDocumentBlock };

function documentBlock(file: MaterialFile, uploadedFileId: string | null): BetaRequestDocumentBlock {
  const base = { type: "document" as const, title: file.fileName, citations: { enabled: true } };
  switch (file.kind) {
    case "text":
      return { ...base, source: { type: "text", media_type: "text/plain", data: file.text } };
    case "blocks":
      // Custom content is cited block by block, with no further chunking by the API.
      return {
        ...base,
        source: { type: "content", content: file.blocks.map((b) => ({ type: "text" as const, text: b.text })) },
        context: file.context,
      };
    case "pdf":
      return {
        ...base,
        source: uploadedFileId
          ? { type: "file", file_id: uploadedFileId }
          : { type: "base64", media_type: "application/pdf", data: file.bytes.toString("base64") },
      };
  }
}

function materialBytes(file: MaterialFile): number {
  switch (file.kind) {
    case "pdf":
      return file.bytes.byteLength;
    case "text":
      return Buffer.byteLength(file.text);
    case "blocks":
      return file.blocks.reduce((n, b) => n + Buffer.byteLength(b.text), Buffer.byteLength(file.context));
  }
}

/**
 * Turns the readable files into document blocks, in order. When the PDFs are too large to
 * send inline, the largest are uploaded to the Files API first. `release` deletes the
 * uploads and must be called when the draft is done.
 */
export async function prepareDocuments(files: readonly MaterialFile[]): Promise<{ documents: PreparedDocument[]; release: () => Promise<void> }> {
  let inline = files.reduce((n, f) => n + materialBytes(f), 0);
  const toUpload = new Set<string>();
  for (const f of [...files].filter((f) => f.kind === "pdf").sort((a, b) => materialBytes(b) - materialBytes(a))) {
    if (inline <= INLINE_BYTES) break;
    toUpload.add(f.fileId);
    inline -= materialBytes(f);
  }

  const uploaded: string[] = [];
  const release = async () => {
    const results = await Promise.allSettled(uploaded.map((id) => anthropic().files.delete(id)));
    results.forEach((r, i) => {
      // The upload also expires on its own within the hour; log so an operator can follow up.
      if (r.status === "rejected") console.error(`Could not delete uploaded evaluation file ${uploaded[i]}`, r.reason);
    });
  };

  try {
    const documents: PreparedDocument[] = [];
    for (const f of files) {
      let fileId: string | null = null;
      if (f.kind === "pdf" && toUpload.has(f.fileId)) {
        const meta = await anthropic().files.upload({
          file: await toFile(f.bytes, f.fileName, { type: "application/pdf" }),
          expires_in_seconds: UPLOAD_EXPIRY_SECONDS,
        });
        uploaded.push(meta.id);
        fileId = meta.id;
      }
      documents.push({
        fileId: f.fileId,
        fileName: f.fileName,
        ...(f.kind === "blocks" ? { anchors: f.blocks.map((b) => b.anchor) } : {}),
        block: documentBlock(f, fileId),
      });
    }
    return { documents, release };
  } catch (error) {
    await release();
    throw error;
  }
}

function recordUsage(sink: CallUsage[], step: CallStep, message: BetaMessage): void {
  sink.push({
    step,
    model: message.model,
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    cacheCreationInputTokens: message.usage.cache_creation_input_tokens ?? 0,
    cacheReadInputTokens: message.usage.cache_read_input_tokens ?? 0,
  });
}

/** Refusals and context overflows end the attempt; a cut-off answer is reported to the caller. */
function checkStop(message: BetaMessage): "complete" | "cut_off" {
  if (message.stop_reason === "refusal") throw new ReaderDeclined(message.stop_details?.category ?? null);
  if (message.stop_reason === "model_context_window_exceeded") throw new MaterialTooLarge();
  return message.stop_reason === "max_tokens" ? "cut_off" : "complete";
}

const requestBase = () => ({
  model: env.ANTHROPIC_MODEL,
  max_tokens: MAX_OUTPUT_TOKENS,
  betas: [FALLBACK_BETA],
  fallbacks: "default" as const,
  thinking: { type: "adaptive" as const },
});

/**
 * Step 1: reads the documents with citations on and returns the claims register. Each claim
 * carries the file and the page, sheet and rows, or paragraphs from the API's citation.
 */
export async function readClaims(
  documents: readonly PreparedDocument[],
  context: { company: string; stage: InputStage },
  usage: CallUsage[],
): Promise<RegisterClaim[]> {
  const message = await anthropic()
    .beta.messages.stream({
      ...requestBase(),
      output_config: { effort: READ_EFFORT },
      system: CLAIMS_SYSTEM_PROMPT,
      messages: [{ role: "user", content: [...documents.map((d) => d.block), { type: "text", text: claimsRequest(context) }] }],
    })
    .finalMessage();
  recordUsage(usage, "claims", message);
  if (checkStop(message) === "cut_off") throw new ReaderOutputInvalid("claims", "the register was cut off");
  return parseClaimsRegister(message.content, documents);
}

function answerJson(message: BetaMessage): unknown {
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** A structured-output call, validated with Zod; one more attempt when the answer is unusable. */
async function structured<T>(
  step: CallStep,
  schema: z.ZodType<T>,
  system: string,
  brief: string,
  effort: BetaOutputConfig["effort"],
  usage: CallUsage[],
): Promise<T> {
  // The schema goes to the API without the SDK's auto-parse, so a refusal or a cut-off answer
  // is seen here rather than thrown as a parse error.
  const format = { type: "json_schema" as const, schema: betaZodOutputFormat(schema).schema };
  let problem = "no answer";
  for (let attempt = 1; attempt <= STRUCTURED_ATTEMPTS; attempt++) {
    const message = await anthropic()
      .beta.messages.stream({
        ...requestBase(),
        output_config: { effort, format },
        system,
        messages: [{ role: "user", content: brief }],
      })
      .finalMessage();
    recordUsage(usage, step, message);
    if (checkStop(message) === "cut_off") {
      problem = "the answer was cut off";
      continue;
    }
    const parsed = schema.safeParse(answerJson(message));
    if (parsed.success) return parsed.data;
    problem = parsed.error.message.slice(0, 500);
  }
  throw new ReaderOutputInvalid(step, problem);
}

/**
 * Step 2: scores the eight dimensions, tests the reader's kill-switches and lists red flags,
 * claims to verify and diligence questions, all by claim id.
 */
export async function scoreRound(
  input: { inputs: EvaluationInputs; financials: Financials; claims: readonly CitedClaim[]; unread: readonly UnreadFile[] },
  usage: CallUsage[],
): Promise<ScoringResult> {
  const output = await structured("scoring", scoringOutputSchema, SCORING_SYSTEM_PROMPT, scoringBrief(input), SCORE_EFFORT, usage);
  return toScoringResult(output, input.claims);
}

/** Intake: copies the engine's figures from the register, each tied to the claim it came from. */
export async function extractFigures(
  context: { company: string; stage: InputStage },
  claims: readonly CitedClaim[],
  usage: CallUsage[],
): Promise<{ figures: ExtractedFigures; sources: FigureSources }> {
  const output = await structured("intake", intakeOutputSchema, INTAKE_SYSTEM_PROMPT, intakeBrief(context, claims), READ_EFFORT, usage);
  return toExtractedFigures(output, claims);
}

/** API failures that mean the service can't be used as configured (credentials, credit, model). */
export function isConfigurationError(error: unknown): boolean {
  return (
    error instanceof Anthropic.CredentialsError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.PaymentRequiredError ||
    error instanceof Anthropic.NotFoundError
  );
}

/** API failures caused by the request content itself: a damaged, protected or oversized file. */
export function isMaterialRejected(error: unknown): boolean {
  return (
    error instanceof MaterialTooLarge ||
    error instanceof Anthropic.BadRequestError ||
    error instanceof Anthropic.ContentTooLargeError ||
    error instanceof Anthropic.UnprocessableEntityError
  );
}

/** Rate limits, overload, timeouts and dropped connections: worth trying again shortly. */
export function isTransientApiError(error: unknown): boolean {
  return (
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.InternalServerError ||
    error instanceof Anthropic.APIConnectionError ||
    error instanceof Anthropic.RequestTimeoutError
  );
}
