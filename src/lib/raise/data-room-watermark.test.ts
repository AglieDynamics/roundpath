import { describe, expect, it } from "vitest";
import { WATERMARK_ANGLE, watermarkFontSize, watermarkLayout, watermarkText } from "./data-room-watermark";

/** A surface point in the rotated frame the positions live in. */
function toFrame(x: number, y: number, width: number, height: number) {
  const dx = x - width / 2;
  const dy = y - height / 2;
  const cos = Math.cos(-WATERMARK_ANGLE);
  const sin = Math.sin(-WATERMARK_ANGLE);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

describe("watermarkText", () => {
  it("names the viewer and the day", () => {
    expect(watermarkText("jane@fund.vc", "12 Dec 2026")).toBe("jane@fund.vc · 12 Dec 2026");
  });
});

describe("watermarkFontSize", () => {
  it("stays within readable bounds", () => {
    expect(watermarkFontSize(200, 1)).toBe(12);
    expect(watermarkFontSize(4_000, 1)).toBe(22);
    expect(watermarkFontSize(4_000, 2)).toBe(44);
    expect(watermarkFontSize(520, 1)).toBe(20);
  });
});

describe("watermarkLayout", () => {
  const surfaces = [
    { width: 1200, height: 1700 },
    { width: 1920, height: 1080 },
    { width: 375, height: 600 },
  ];

  it.each(surfaces)("covers every corner of $width x $height", ({ width, height }) => {
    const textWidth = 320;
    const layout = watermarkLayout({ width, height, textWidth, fontSize: 20 });
    const ys = layout.positions.map((p) => p.y);
    const xs = layout.positions.map((p) => p.x);
    for (const [cx, cy] of [
      [0, 0],
      [width, 0],
      [0, height],
      [width, height],
    ] as const) {
      const p = toFrame(cx, cy, width, height);
      expect(p.y).toBeGreaterThanOrEqual(Math.min(...ys) - layout.stepY / 2);
      expect(p.y).toBeLessThanOrEqual(Math.max(...ys) + layout.stepY / 2);
      expect(p.x).toBeGreaterThanOrEqual(Math.min(...xs) - textWidth / 2);
      expect(p.x).toBeLessThanOrEqual(Math.max(...xs) + textWidth / 2);
    }
  });

  it("staggers alternate rows by half a step", () => {
    const layout = watermarkLayout({ width: 800, height: 800, textWidth: 200, fontSize: 16 });
    const rowStart = (y: number) => Math.min(...layout.positions.filter((p) => p.y === y).map((p) => p.x));
    expect(rowStart(layout.stepY) - rowStart(0)).toBeCloseTo(layout.stepX / 2);
  });

  it("keeps the mark count proportional to the area it covers", () => {
    const width = 4000;
    const height = 5000;
    const layout = watermarkLayout({ width, height, textWidth: 600, fontSize: 44 });
    const diameter = Math.hypot(width, height);
    // At most twice the cells of the square around the rotated surface (edge rows and columns round up).
    expect(layout.positions.length).toBeLessThan((2 * diameter ** 2) / (layout.stepX * layout.stepY));
  });

  it("draws nothing on an empty surface", () => {
    expect(watermarkLayout({ width: 0, height: 900, textWidth: 100, fontSize: 12 }).positions).toEqual([]);
  });
});
