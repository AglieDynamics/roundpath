import { NextResponse } from "next/server";
import { z } from "zod";
import { hitRateLimit } from "@/lib/api/rate-limit";
import { clientIp } from "@/lib/http";
import { DECK_RULE, deckUploadToken, registerDeckUpload } from "@/lib/intake/deck-upload";
import { findPublicForm } from "@/lib/intake/forms";
import { UploadRejected } from "@/lib/upload-rules";

/**
 * Upload intent for the public pitch form: registers a pending deck in the investor's workspace
 * and answers with a presigned PUT URL and an upload token the submission must present.
 * Rate-limited per connection and per form. Unknown or closed forms get a bare 404.
 */

const MAX_BODY_BYTES = 1024;
const HOUR_MS = 3_600_000;
const UPLOADS_PER_CONNECTION_PER_HOUR = 20;
const UPLOADS_PER_FORM_PER_HOUR = 300;

const NO_STORE = { "Cache-Control": "no-store" };

const intentSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(DECK_RULE.maxBytes),
  contentType: z.literal("application/pdf"),
});

const problem = (status: number, error: string, extra: Record<string, string> = {}) =>
  NextResponse.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Malformed JSON is answered as a bad request by the caller.
    return null;
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/intake/[slug]/uploads">) {
  const { slug } = await params;
  const ip = clientIp(request.headers) ?? "unknown";
  const parsed = intentSchema.safeParse(await readBody(request));

  const form = await findPublicForm(slug);
  if (!form) return new NextResponse(null, { status: 404, headers: NO_STORE });
  if (!parsed.success) {
    const tooLarge = parsed.error.issues.some((issue) => issue.path[0] === "sizeBytes" && issue.code === "too_big");
    return problem(400, `${tooLarge ? "That file is too large" : "Choose your deck again"}. Use a ${DECK_RULE.label}.`);
  }

  const limits = [
    {
      key: `apply.upload:${form.workspaceId}:${ip}`,
      limit: UPLOADS_PER_CONNECTION_PER_HOUR,
      message: "Too many uploads from this connection. Try again in an hour.",
    },
    {
      key: `apply.upload:${form.workspaceId}`,
      limit: UPLOADS_PER_FORM_PER_HOUR,
      message: "This form is taking a lot of uploads right now. Try again in an hour.",
    },
  ];
  for (const { key, limit, message } of limits) {
    const state = await hitRateLimit(key, limit, HOUR_MS);
    if (!state.allowed) return problem(429, message, { "Retry-After": String(state.retryAfterSeconds) });
  }

  try {
    const { fileId, uploadUrl } = await registerDeckUpload(form.workspaceId, parsed.data);
    return NextResponse.json({ fileId, uploadUrl, uploadToken: deckUploadToken(form.workspaceId, fileId) }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof UploadRejected) return problem(400, error.message);
    throw error;
  }
}
