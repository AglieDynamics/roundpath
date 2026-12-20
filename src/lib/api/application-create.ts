import "server-only";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "@/db";
import { files } from "@/db/schema";
import { DECK_RULE, storeDeckBytes } from "@/lib/intake/deck-upload";
import { loadPitchForm } from "@/lib/intake/forms";
import { submitApplication } from "@/lib/intake/submit";
import { deleteObject } from "@/lib/storage";
import { UploadRejected } from "@/lib/upload-rules";
import type { ApiContext } from "./handler";
import { parseJsonText, parseWith, readJson } from "./handler";
import { ApiError, fieldDetails } from "./errors";
import { OutboundError, safeRequest } from "./safe-fetch";
import { applicationCreateJsonSchema, applicationCreateMultipartDataSchema } from "./schemas";

/**
 * POST /v1/applications: an application from the investor's own form, with the deck as a
 * multipart file part or an https URL that RoundPath fetches once (SSRF-guarded, 50 MB, 20 s).
 * It then goes through exactly the same checks, scoring and webhooks as the hosted form.
 */

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
const DECK_FETCH_TIMEOUT_MS = 20_000;
const DECK_FETCH_MAX_REDIRECTS = 3;

type Submission = {
  data: z.output<typeof applicationCreateMultipartDataSchema>;
  deck: { kind: "file"; filename: string; bytes: Buffer } | { kind: "url"; url: string };
};

const deckProblem = (message: string, field = "deck") => new ApiError("validation_failed", message, [{ field, message }]);

async function readSubmission(request: Request): Promise<Submission> {
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (type.startsWith("application/json")) {
    const { deckUrl, ...data } = await readJson(request, applicationCreateJsonSchema);
    return { data, deck: { kind: "url", url: deckUrl } };
  }
  if (!type.startsWith("multipart/form-data")) {
    throw new ApiError("unsupported_media_type", "Send multipart/form-data with data and deck parts, or JSON with a deckUrl.");
  }
  if (Number(request.headers.get("content-length") ?? 0) > DECK_RULE.maxBytes + MULTIPART_OVERHEAD_BYTES) {
    throw new ApiError("payload_too_large", `The deck can be up to ${DECK_RULE.label}.`);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // A body that doesn't parse as multipart is the caller's mistake.
    throw new ApiError("invalid_request", "The multipart body couldn’t be read.");
  }
  const dataPart = form.get("data");
  if (typeof dataPart !== "string") throw new ApiError("invalid_request", "Add a data part with the application as JSON.");
  const data = parseWith(applicationCreateMultipartDataSchema, parseJsonText(dataPart));
  const deck = form.get("deck");
  if (!(deck instanceof File)) throw deckProblem("Add the deck as a file part named deck.");
  if (deck.size === 0 || deck.size > DECK_RULE.maxBytes) throw deckProblem(`Use a ${DECK_RULE.label}.`);
  return { data, deck: { kind: "file", filename: deck.name || "deck.pdf", bytes: Buffer.from(await deck.arrayBuffer()) } };
}

async function fetchDeck(url: string): Promise<{ filename: string; bytes: Buffer }> {
  try {
    const response = await safeRequest(url, {
      method: "GET",
      headers: { Accept: "application/pdf" },
      timeoutMs: DECK_FETCH_TIMEOUT_MS,
      maxResponseBytes: DECK_RULE.maxBytes,
      overflow: "error",
      maxRedirects: DECK_FETCH_MAX_REDIRECTS,
    });
    if (response.status < 200 || response.status >= 300) throw deckProblem(`The deck URL answered ${response.status}.`, "deckUrl");
    if (response.body.length === 0) throw deckProblem("The deck URL returned an empty file.", "deckUrl");
    const name = decodeURIComponent(new URL(response.url).pathname.split("/").pop() ?? "");
    return { filename: name.toLowerCase().endsWith(".pdf") ? name : "deck.pdf", bytes: response.body };
  } catch (error) {
    if (error instanceof OutboundError) {
      throw deckProblem(error.reason === "too_large" ? `The deck can be up to ${DECK_RULE.label}.` : error.message, "deckUrl");
    }
    throw error;
  }
}

/** Removes a stored deck whose application was refused, so it doesn't linger in storage. */
async function discardDeck(workspaceId: string, fileId: string): Promise<void> {
  const [file] = await getDb()
    .delete(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
    .returning({ storageKey: files.storageKey });
  if (file) await deleteObject(file.storageKey);
}

/** Creates an application for the API key's workspace; returns its id. */
export async function createApplicationFromApi(request: Request, api: ApiContext): Promise<string> {
  const { data, deck } = await readSubmission(request);
  const source = deck.kind === "file" ? deck : await fetchDeck(deck.url);

  let deckFileId: string;
  try {
    deckFileId = await storeDeckBytes(api.workspaceId, source);
  } catch (error) {
    if (error instanceof UploadRejected) throw deckProblem(error.message, deck.kind === "file" ? "deck" : "deckUrl");
    throw error;
  }

  const form = await loadPitchForm(api.workspaceId);
  const { consent, externalRef, ...fields } = data;
  const outcome = await submitApplication(
    { workspaceId: api.workspaceId, investorName: api.workspaceName, questions: form?.questions ?? [], channel: "api" },
    { fields, deckFileId, consentedFields: consent.fields, consentedAt: new Date(consent.at), externalRef: externalRef ?? null },
    api.actor,
  );
  if (!outcome.ok) {
    await discardDeck(api.workspaceId, deckFileId);
    throw new ApiError("validation_failed", outcome.message, fieldDetails(outcome.fieldErrors));
  }
  return outcome.applicationId;
}
