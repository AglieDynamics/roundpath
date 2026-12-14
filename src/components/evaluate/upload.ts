import type { ActionResult } from "@/lib/action-result";
import { CSV, DOCX, PDF, XLSX, type MaterialContentType } from "@/lib/evaluate/material";

/** The upload reached storage but storage refused it, or the network dropped. */
export class UploadFailed extends Error {}

const BY_EXTENSION: Record<string, MaterialContentType> = { pdf: PDF, csv: CSV, xlsx: XLSX, docx: DOCX };

/**
 * The accepted content type of a picked file. Browsers report CSV inconsistently (often as
 * an Excel type on Windows), so the extension decides.
 */
export function materialContentType(file: File): MaterialContentType | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXTENSION[extension] ?? null;
}

/** PUTs the file to a presigned URL, reporting real upload progress (0..1). */
export function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadFailed(`Storage answered ${xhr.status}`)));
    xhr.onerror = () => reject(new UploadFailed("Network error"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

/** The two server actions around a direct upload: register the file, then verify it. */
export type UploadSteps<C extends string> = {
  begin: (file: { filename: string; contentType: C; sizeBytes: number }) => Promise<ActionResult<{ fileId: string; uploadUrl: string }>>;
  finish: (fileId: string) => Promise<ActionResult<{ fileId: string }>>;
};

export type UploadOutcome = { ok: true; fileId: string } | { ok: false; error: string };

/**
 * Uploads one file straight to storage: registers it, PUTs the bytes with progress, then has
 * the server verify it. Reports "verifying" once the bytes are sent. Rejects with an
 * AbortError when `signal` aborts.
 */
export async function uploadDirect<C extends string>(
  file: File,
  contentType: C,
  steps: UploadSteps<C>,
  onProgress: (phase: "uploading" | "verifying", ratio: number) => void,
  signal: AbortSignal,
): Promise<UploadOutcome> {
  const begun = await steps.begin({ filename: file.name, contentType, sizeBytes: file.size });
  if (!begun.ok) return { ok: false, error: begun.error };
  try {
    await putWithProgress(begun.data.uploadUrl, file, contentType, (ratio) => onProgress("uploading", ratio), signal);
  } catch (error) {
    if (error instanceof UploadFailed) return { ok: false, error: "The upload didn’t finish. Check your connection and try again." };
    throw error;
  }
  onProgress("verifying", 1);
  const finished = await steps.finish(begun.data.fileId);
  return finished.ok ? { ok: true, fileId: finished.data.fileId } : { ok: false, error: finished.error };
}
