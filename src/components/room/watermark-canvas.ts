import { WATERMARK_ANGLE, watermarkFontSize, watermarkLayout } from "@/lib/raise/data-room-watermark";

/*
 * Fixed colours, not theme tokens: the mark is drawn on the document itself (paper-white
 * pages, photos), not on the app's background. A light outline under a dark fill keeps it
 * visible on dark images and light pages alike.
 */
const FILL = "rgb(15 23 42 / 20%)";
const OUTLINE = "rgb(255 255 255 / 35%)";

/**
 * Burns the viewer's watermark into a rendered canvas: diagonal, repeated rows of `text`.
 * It becomes part of the page's pixels rather than a layer on top, so it can't be clicked
 * or deleted away from the page. Call after the page or image is drawn.
 */
export function drawWatermark(canvas: HTMLCanvasElement, text: string, pixelRatio: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const fontSize = watermarkFontSize(canvas.width, pixelRatio);
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";

  ctx.save();
  ctx.font = `600 ${fontSize}px ${family}`;
  const { positions } = watermarkLayout({
    width: canvas.width,
    height: canvas.height,
    textWidth: ctx.measureText(text).width,
    fontSize,
  });
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(WATERMARK_ANGLE);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1, fontSize / 12);
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = FILL;
  for (const { x, y } of positions) {
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}
