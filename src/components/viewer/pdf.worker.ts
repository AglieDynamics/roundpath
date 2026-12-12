/**
 * Web Worker entry for pdf.js. The bundler builds this file as its own worker chunk (see
 * `loadPdfjs`), and the imported module starts pdf.js's message handler on the worker port.
 */
import "pdfjs-dist/build/pdf.worker.min.mjs";
