/**
 * Layout of the viewer-email watermark drawn over data room pages and images: the text is
 * repeated diagonally in staggered rows that cover the whole surface at any aspect ratio.
 * Pure geometry (no canvas): the viewer measures the text and draws at these positions.
 */

/** Rotation of the watermark rows, in radians (30° rising to the right). */
export const WATERMARK_ANGLE = -Math.PI / 6;

/** "jane@fund.vc · 12 Dec 2026": who opened the file, and when. */
export function watermarkText(email: string, dateLabel: string): string {
  return `${email} · ${dateLabel}`;
}

/** Font size in device pixels: scales with the surface, readable on phones, never shouting on big screens. */
export function watermarkFontSize(widthPx: number, pixelRatio: number): number {
  const ratio = Math.max(1, pixelRatio);
  return Math.round(Math.min(22 * ratio, Math.max(12 * ratio, widthPx / 26)));
}

export type WatermarkLayout = {
  /** Horizontal distance between repeats in a row, from centre to centre. */
  stepX: number;
  /** Distance between rows. */
  stepY: number;
  /**
   * Text centres in the rotated frame: origin at the surface centre, x along the row.
   * Draw by translating to the centre, rotating by WATERMARK_ANGLE, then filling each.
   */
  positions: { x: number; y: number }[];
};

/**
 * Positions covering every point of a `width` x `height` surface after rotation. Rows reach
 * the surface's circumscribed circle, and alternate rows shift half a step, so no corner or
 * column is left without a mark.
 */
export function watermarkLayout(input: { width: number; height: number; textWidth: number; fontSize: number }): WatermarkLayout {
  const { width, height, fontSize } = input;
  const textWidth = Math.max(input.textWidth, fontSize);
  const stepX = textWidth + fontSize * 4;
  const stepY = fontSize * 5;
  if (width <= 0 || height <= 0 || fontSize <= 0) return { stepX, stepY, positions: [] };

  const radius = Math.hypot(width, height) / 2;
  const rows = Math.ceil(radius / stepY);
  // One extra column each side absorbs the half-step shift of alternate rows.
  const cols = Math.ceil(radius / stepX) + 1;
  const positions: { x: number; y: number }[] = [];
  for (let row = -rows; row <= rows; row++) {
    const shift = Math.abs(row) % 2 === 1 ? stepX / 2 : 0;
    for (let col = -cols; col <= cols; col++) {
      positions.push({ x: col * stepX + shift, y: row * stepY });
    }
  }
  return { stepX, stepY, positions };
}
