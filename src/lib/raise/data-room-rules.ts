/**
 * Data room rules: folders, file kinds, grants, quota and recipient display.
 * Pure and clock-injected: safe for client, server and tests.
 */
import { linkState, type LinkState } from "@/lib/raise/links-rules";
import { UPLOAD_RULES } from "@/lib/upload-rules";

export const FOLDER_NAME_MAX = 60;
export const FILE_LABEL_MAX = 120;
export const MAX_FOLDERS = 20;
/** Digits in the one-time code a viewer types to confirm their email. */
export const ROOM_CODE_LENGTH = 6;
/** Minutes a one-time code stays valid. */
export const ROOM_CODE_TTL_MINUTES = 10;

// ---------- folders ----------

export type FolderKind = "financials" | "legal" | "cap_table" | "product" | "other";

/** The folders every data room starts with, in order. */
export const DEFAULT_FOLDERS: readonly { kind: Exclude<FolderKind, "other">; name: string }[] = [
  { kind: "financials", name: "Financials" },
  { kind: "legal", name: "Legal" },
  { kind: "cap_table", name: "Cap table" },
  { kind: "product", name: "Product" },
];

/**
 * The default folders are the room's structure: they can be renamed and reordered but stay.
 * Custom folders can be deleted once they hold no files.
 */
export function canDeleteFolder(folder: { kind: FolderKind; fileCount: number }): boolean {
  return folder.kind === "other" && folder.fileCount === 0;
}

/** The ids with `id` moved one place up (-1) or down (+1); unchanged at either end or when absent. */
export function moveId(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** True when `proposed` is exactly a reordering of `current` (same ids, no repeats). */
export function isPermutation(current: readonly string[], proposed: readonly string[]): boolean {
  if (current.length !== proposed.length) return false;
  const remaining = new Set(current);
  for (const id of proposed) {
    if (!remaining.delete(id)) return false;
  }
  return remaining.size === 0;
}

// ---------- files ----------

export type DataRoomFileKind = "pdf" | "image" | "spreadsheet" | "document" | "presentation" | "csv";

const KIND_BY_TYPE: Record<string, DataRoomFileKind> = {
  "application/pdf": "pdf",
  "image/png": "image",
  "image/jpeg": "image",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "spreadsheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentation",
  "text/csv": "csv",
};

export const FILE_KIND_LABEL: Record<DataRoomFileKind, string> = {
  pdf: "PDF",
  image: "Image",
  spreadsheet: "Excel",
  document: "Word",
  presentation: "PowerPoint",
  csv: "CSV",
};

/** Short tag for file-type badges, the extension people recognise. */
export const FILE_KIND_BADGE: Record<DataRoomFileKind, string> = {
  pdf: "PDF",
  image: "IMG",
  spreadsheet: "XLSX",
  document: "DOCX",
  presentation: "PPTX",
  csv: "CSV",
};

export function fileKind(contentType: string): DataRoomFileKind | null {
  return KIND_BY_TYPE[contentType] ?? null;
}

/** PDFs and images open in the watermarked viewer; every other type can only be downloaded. */
export function opensInViewer(contentType: string): boolean {
  const kind = fileKind(contentType);
  return kind === "pdf" || kind === "image";
}

export type DataRoomContentType = (typeof UPLOAD_RULES.data_room.types)[number];

export function isDataRoomContentType(value: string): value is DataRoomContentType {
  return (UPLOAD_RULES.data_room.types as readonly string[]).includes(value);
}

const TYPE_BY_EXTENSION: Record<string, DataRoomContentType> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
};

/**
 * The accepted content type for a picked file. Browsers leave the type blank or report a
 * legacy one for some files (Windows labels CSV as `application/vnd.ms-excel`), so an
 * unaccepted type falls back to the extension. Null when neither is accepted.
 */
export function dataRoomContentType(file: { name: string; type: string }): DataRoomContentType | null {
  if (isDataRoomContentType(file.type)) return file.type;
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  return (extension && TYPE_BY_EXTENSION[extension]) || null;
}

/** A readable default label from a file name: "Cap_table_2026-Q3.xlsx" -> "Cap table 2026-Q3". */
export function labelFromFilename(filename: string): string {
  const base = filename
    .replace(/\.[^./\\]+$/, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (base || "Untitled file").slice(0, FILE_LABEL_MAX);
}

/** The name a download saves under: the label investors see, with the original extension. */
export function downloadFilename(label: string, filename: string): string {
  const extension = /\.[a-z0-9]+$/i.exec(filename)?.[0] ?? "";
  return `${label}${extension.toLowerCase()}`;
}

// ---------- quota ----------

export type QuotaUsage = {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  /** Share of the limit in use, 0..1 (1 when there is no allowance). */
  ratio: number;
  /** Most of the space is used: worth a warning. */
  nearlyFull: boolean;
};

const NEARLY_FULL_RATIO = 0.9;

export function quotaUsage(usedBytes: number, limitBytes: number): QuotaUsage {
  const used = Math.max(0, usedBytes);
  const limit = Math.max(0, limitBytes);
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  return {
    usedBytes: used,
    limitBytes: limit,
    remainingBytes: Math.max(0, limit - used),
    ratio,
    nearlyFull: ratio >= NEARLY_FULL_RATIO,
  };
}

/** Whether adding `addBytes` keeps the workspace within its allowance. */
export function fitsQuota(usedBytes: number, addBytes: number, limitBytes: number): boolean {
  return addBytes >= 0 && usedBytes + addBytes <= limitBytes;
}

// ---------- grants ----------

export type GrantState = LinkState;

/** A grant has the same lifecycle as a tracked deck link: revoked wins over expired. */
export function grantState(grant: { revokedAt: Date | null; expiresAt: Date | null }, now: Date): GrantState {
  return linkState(grant, now);
}

/**
 * What the public room shows for a grant: its own state, or "closed" when the workspace no
 * longer has data room access at all (plan ended and the read-only period is over).
 */
export type RoomState = GrantState | "closed";

export function roomState(
  grant: { revokedAt: Date | null; expiresAt: Date | null },
  workspaceHasDataRoom: boolean,
  now: Date,
): RoomState {
  const state = grantState(grant, now);
  if (state !== "active") return state;
  return workspaceHasDataRoom ? "active" : "closed";
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Who a grant is for: the board investor's name, or the email it was shared with. */
export function grantRecipientLabel(grant: { investorName: string | null; recipientEmail: string }): string {
  return grant.investorName ?? grant.recipientEmail;
}

/**
 * The grant's email with most of the local part hidden, for the public verification step:
 * "jane.doe@northfield.vc" -> "j•••@northfield.vc". Enough to recognise, not to harvest.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

export type AccessAction = "view" | "download";

export const ACCESS_ACTION_LABEL: Record<AccessAction, string> = { view: "Viewed", download: "Downloaded" };

export function isAccessAction(value: string): value is AccessAction {
  return value === "view" || value === "download";
}
