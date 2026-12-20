import s from "./charts.module.css";

const WIDTH = 88;
const HEIGHT = 28;
const PAD = 3;

/**
 * A trend at a glance beside the figure it belongs to (the figure carries the value; this
 * carries the shape). Gaps where a month wasn't reported; the latest point is dotted.
 */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const known = values.filter((v): v is number => v != null);
  if (known.length < 2) return null;
  const min = Math.min(...known);
  const max = Math.max(...known);
  const x = (i: number) => PAD + (i / Math.max(1, values.length - 1)) * (WIDTH - PAD * 2);
  const y = (v: number) => (max === min ? HEIGHT / 2 : PAD + (1 - (v - min) / (max - min)) * (HEIGHT - PAD * 2));

  let d = "";
  let open = false;
  values.forEach((v, i) => {
    if (v == null) {
      open = false;
      return;
    }
    d += `${open ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    open = true;
  });
  const last = values.reduce<number | null>((found, v, i) => (v != null ? i : found), null)!;

  return (
    <svg className={s.spark} width={WIDTH} height={HEIGHT} role="img" aria-label={label}>
      <path className={s.sparkLine} d={d} />
      <circle className={s.sparkDot} cx={x(last)} cy={y(values[last]!)} r={2.5} />
    </svg>
  );
}
