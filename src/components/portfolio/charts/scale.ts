/**
 * Scales, ticks and value formats for the holdings charts. Pure: shared by the client chart
 * components and their tests. Text always goes through `@/lib/format`.
 */
import { DASH, money, multiple, percent } from "@/lib/format";

export type ValueFormat =
  | { kind: "money"; currency: string }
  | { kind: "multiple" }
  /** A ratio such as an IRR of 0.153, shown as 15.3%. */
  | { kind: "ratio" }
  | { kind: "months" }
  | { kind: "count" };

export function formatValue(value: number | null, format: ValueFormat): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  switch (format.kind) {
    case "money":
      return money(value, format.currency);
    case "multiple":
      return multiple(value);
    case "ratio":
      return percent(value, { ratio: true, digits: 1 });
    case "months":
      return `${(Math.round(value * 10) / 10).toLocaleString("en-GB", { maximumFractionDigits: 1 })} mo`;
    case "count":
      return Math.round(value).toLocaleString("en-GB");
  }
}

/** Axis tick text: like formatValue, but whole percentages and short multiples (0.25× stays 0.25×, never 0.3×). */
export function formatTick(value: number, format: ValueFormat): string {
  if (format.kind === "ratio") return percent(value, { ratio: true, digits: 0 });
  if (format.kind === "multiple") return `${trimTrailingZeros(value.toFixed(2))}×`;
  if (format.kind === "months") return `${Math.round(value)}`;
  return formatValue(value, format);
}

function trimTrailingZeros(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** 1, 2, 2.5 or 5 times a power of ten: the step that gives about `count` intervals. */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/**
 * Round tick values covering [min, max], always including zero when the range spans or
 * touches it. A flat range gets a little room around its value.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (lo === hi) {
    if (lo > 0) [lo, hi] = [0, hi * 1.5];
    else if (lo < 0) [lo, hi] = [lo * 1.5, 0];
    else hi = 1;
  }
  const step = niceStep(hi - lo, count);
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** Indexes of x labels to print: about one per `minGap` pixels, always the first and last. */
export function labelIndexes(count: number, plotWidth: number, minGap: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const fits = Math.max(2, Math.floor(plotWidth / minGap));
  const step = Math.ceil((count - 1) / (fits - 1));
  const out: number[] = [];
  for (let i = 0; i < count - 1; i += step) out.push(i);
  // Drop the label before the last when the two would sit closer than one step.
  if (out.length > 1 && count - 1 - out[out.length - 1]! < step) out.pop();
  out.push(count - 1);
  return out;
}
