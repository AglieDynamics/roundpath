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
