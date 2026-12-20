/**
 * Rules for the investor's pitch form settings: the public slug, the accent colour (with a
 * readable text colour picked for it), optional questions, whether founders get their deck
 * scorecard, and where the logo is served. Pure: client, server and tests.
 */
import { z } from "zod";

export const FORM_SLUG_MIN = 3;
export const FORM_SLUG_MAX = 60;
export const FORM_TITLE_MAX = 120;
export const FORM_INTRO_MAX = 1000;
export const QUESTION_LABEL_MAX = 200;
export const MAX_QUESTIONS = 8;
export const DEFAULT_ACCENT = "#0052ff";

const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const HEX = /^#[0-9a-f]{6}$/i;
const QUESTION_ID = /^[a-z0-9]{4,32}$/;

export function isFormSlug(value: string): boolean {
  return value.length >= FORM_SLUG_MIN && value.length <= FORM_SLUG_MAX && SLUG.test(value) && !value.includes("--");
}

/**
 * The public URL of a form's logo. The file id is part of the path, so the response can be
 * cached for good: a new logo is a new file with a new URL.
 */
export function logoPath(formSlug: string, fileId: string): string {
  return `/api/intake/${formSlug}/logo/${fileId}`;
}

/** A fresh id for a new question; ids stay fixed so stored answers keep their question. */
export function newQuestionId(): string {
  return `q${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 0xff) + 0.7152 * channel((n >> 8) & 0xff) + 0.0722 * channel(n & 0xff);
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE = "#ffffff";
const NAVY = "#0f172a";

/** Text colour for buttons on the accent: white or navy, whichever reads better. */
export function accentTextColor(accent: string): string {
  return contrastRatio(accent, WHITE) >= contrastRatio(accent, NAVY) ? WHITE : NAVY;
}

export const questionSchema = z.object({
  id: z.string().regex(QUESTION_ID, "Refresh the page and add the question again"),
  label: z
    .string()
    .trim()
    .min(3, "Write the question")
    .max(QUESTION_LABEL_MAX, `Keep questions under ${QUESTION_LABEL_MAX} characters`),
  required: z.boolean(),
});

export const pitchFormSettingsSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(isFormSlug, `Use ${FORM_SLUG_MIN} to ${FORM_SLUG_MAX} lowercase letters, numbers and single hyphens`),
  title: z.string().trim().min(1, "Give the form a title").max(FORM_TITLE_MAX, `Keep the title under ${FORM_TITLE_MAX} characters`),
  intro: z
    .string()
    .trim()
    .max(FORM_INTRO_MAX, `Keep the introduction under ${FORM_INTRO_MAX} characters`)
    .transform((v) => (v === "" ? null : v)),
  accentColor: z
    .string()
    .trim()
    .refine((v) => v === "" || HEX.test(v), "Use a colour like #0052ff")
    .transform((v) => (v === "" ? null : v.toLowerCase())),
  questions: z
    .array(questionSchema)
    .max(MAX_QUESTIONS, `Add up to ${MAX_QUESTIONS} questions`)
    .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, "Each question needs its own id"),
  shareScorecardWithFounder: z.boolean(),
  active: z.boolean(),
});

export type PitchFormSettingsInput = z.input<typeof pitchFormSettingsSchema>;
export type PitchFormSettings = z.output<typeof pitchFormSettingsSchema>;
