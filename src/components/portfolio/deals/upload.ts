"use client";

import {
  beginDealDocumentUploadAction,
  finishDealDocumentUploadAction,
} from "@/app/(app)/w/[slug]/portfolio/deals/actions";
import { acceptFor, contentTypeOf, UPLOAD_RULES } from "@/lib/upload-rules";

export const DEAL_FILE_RULE = UPLOAD_RULES.deal_document;
export const DEAL_FILE_ACCEPT = acceptFor("deal_document");

type DealContentType = (typeof DEAL_FILE_RULE.types)[number];

function isDealContentType(type: string): type is DealContentType {
  return (DEAL_FILE_RULE.types as readonly string[]).includes(type);
}

/** Why a picked file can't be uploaded as a deal document, or null when it can. */
export function dealFileProblem(file: File): string | null {
  if (!isDealContentType(contentTypeOf(file))) return `Use a ${DEAL_FILE_RULE.label}.`;
  if (file.size > DEAL_FILE_RULE.maxBytes) return `That file is too large. Use a ${DEAL_FILE_RULE.label}.`;
  return null;
}

/** PUTs the file to the presigned URL, reporting real upload progress (0..1). */
function putWithProgress(url: string, file: File, onProgress: (ratio: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentTypeOf(file));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage answered ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export type UploadOutcome = { ok: true } | { ok: false; error: string; cancelled: boolean };

/**
 * Uploads a document and attaches it to a deal: register, PUT to storage, then verify and attach.
 * Returns a message safe to show when any step fails.
 */
export async function uploadDealDocument(input: {
  slug: string;
  dealId: string;
  file: File;
  label: string;
  onProgress: (ratio: number) => void;
  signal: AbortSignal;
}): Promise<UploadOutcome> {
  const contentType = contentTypeOf(input.file);
  if (!isDealContentType(contentType)) return { ok: false, error: `Use a ${DEAL_FILE_RULE.label}.`, cancelled: false };
  const begun = await beginDealDocumentUploadAction(input.slug, {
    dealId: input.dealId,
    filename: input.file.name,
    contentType,
    sizeBytes: input.file.size,
  });
  if (!begun.ok) return { ok: false, error: begun.error, cancelled: false };
  try {
    await putWithProgress(begun.data.uploadUrl, input.file, input.onProgress, input.signal);
  } catch (error) {
    const cancelled = error instanceof DOMException && error.name === "AbortError";
    return { ok: false, error: "The upload didn’t finish. Check your connection and try again.", cancelled };
  }
  const finished = await finishDealDocumentUploadAction(input.slug, { dealId: input.dealId, fileId: begun.data.fileId, label: input.label });
  return finished.ok ? { ok: true } : { ok: false, error: finished.error, cancelled: false };
}
