/** Upload limits and file-signature checks. Pure: safe for client and server. */

/** Upload rules per purpose. Types are checked by MIME and, where possible, file signature. */
export const UPLOAD_RULES = {
  deck: { types: ["application/pdf"], maxBytes: 50 * 1024 ** 2, label: "PDF up to 50 MB" },
  /** Decks founders attach to a pitch-form application; stored in the investor's workspace. */
  application_deck: { types: ["application/pdf"], maxBytes: 50 * 1024 ** 2, label: "PDF up to 50 MB" },
  data_room: {
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/csv",
      "image/png",
      "image/jpeg",
    ],
    maxBytes: 100 * 1024 ** 2,
    label: "PDF, Excel, Word, PowerPoint, CSV or image, up to 100 MB",
  },
  deal_document: {
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/csv",
      "image/png",
      "image/jpeg",
    ],
    maxBytes: 100 * 1024 ** 2,
    label: "PDF, Excel, Word, PowerPoint, CSV or image, up to 100 MB",
  },
  order_input: {
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/csv",
    ],
    maxBytes: 200 * 1024 ** 2,
    label: "PDF, XLSX, DOCX or CSV, up to 200 MB",
  },
  /** An investor's pitch-form logo, served publicly: raster images only, never SVG (it can carry script). */
  logo: { types: ["image/png", "image/jpeg", "image/webp"], maxBytes: 1024 ** 2, label: "PNG, JPEG or WebP up to 1 MB" },
} as const;

export type UploadPurpose = keyof typeof UPLOAD_RULES;

/** How many leading bytes `matchesSignature` needs to recognise every type it knows (WebP's form type sits at bytes 8 to 11). */
export const SIGNATURE_BYTES = 12;

function ascii(head: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...head.subarray(from, to));
}

const SIGNATURES: Record<string, (head: Uint8Array) => boolean> = {
  "application/pdf": (h) => ascii(h, 0, 5) === "%PDF-",
  // Office Open XML files are ZIP containers.
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": isZip,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": isZip,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": isZip,
  "image/png": (h) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => h[i] === b),
  "image/jpeg": (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
  // A RIFF container whose form type is WEBP.
  "image/webp": (h) => ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 12) === "WEBP",
};

function isZip(h: Uint8Array): boolean {
  return h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04;
}

export class UploadRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadRejected";
  }
}

export function checkUpload(purpose: UploadPurpose, contentType: string, sizeBytes: number): void {
  const rule = UPLOAD_RULES[purpose];
  if (!(rule.types as readonly string[]).includes(contentType)) {
    throw new UploadRejected(`That file type isn’t accepted here. Use ${rule.label}.`);
  }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > rule.maxBytes) {
    throw new UploadRejected(`That file is too large. Use ${rule.label}.`);
  }
}

/** True when the file's first bytes match its declared type (types without a known signature pass). */
export function matchesSignature(contentType: string, head: Uint8Array): boolean {
  const check = SIGNATURES[contentType];
  return check ? check(head) : true;
}

/**
 * Whether a stored file's contents match its declared type. `readHead` returns up to the given
 * number of leading bytes; this asks for as many as the longest signature needs, so callers
 * never pick the count themselves.
 */
export async function storedFileMatchesType(contentType: string, readHead: (bytes: number) => Promise<Uint8Array>): Promise<boolean> {
  return matchesSignature(contentType, await readHead(SIGNATURE_BYTES));
}

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** A file's MIME type, falling back to its extension when the browser reports none. */
export function contentTypeOf(file: { name: string; type: string }): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

/** An `accept` attribute value for a file input, from an upload rule's types. */
export function acceptFor(purpose: UploadPurpose): string {
  const types = UPLOAD_RULES[purpose].types as readonly string[];
  const extensions = Object.entries(MIME_BY_EXTENSION)
    .filter(([, mime]) => types.includes(mime))
    .map(([ext]) => `.${ext}`);
  return [...types, ...extensions].join(",");
}
