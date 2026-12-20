import type * as PdfJs from "pdfjs-dist";

export type PdfJsModule = typeof PdfJs;

let loading: Promise<PdfJsModule> | null = null;

/**
 * Loads pdf.js in the browser on first use and connects its worker. Call only from effects
 * or event handlers: pdf.js needs browser APIs and must never load during server rendering.
 * Pages render on the main thread (no renderer worker), which pdf.js falls back to by design.
 */
export function loadPdfjs(): Promise<PdfJsModule> {
  loading ??= import("pdfjs-dist").then(
    (pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerPort ??= new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
      return pdfjs;
    },
    (error: unknown) => {
      // Let the next call try again (e.g. after a dropped connection) instead of caching the failure.
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** Reads a local PDF and returns its page count; throws for files pdf.js can't open. */
export async function countPdfPages(file: Blob): Promise<number> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    return doc.numPages;
  } finally {
    await task.destroy();
  }
}
