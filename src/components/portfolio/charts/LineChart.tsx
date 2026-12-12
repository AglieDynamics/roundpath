"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import ui from "@/components/ui/ui.module.css";
import { formatTick, formatValue, labelIndexes, niceTicks, type ValueFormat } from "./scale";
import s from "./charts.module.css";

export type LineSeries = { name: string; values: (number | null)[]; tone: "primary" | "secondary" };

type Props = {
  title: string;
  description?: string;
  /** One label per point, oldest first. */
  labels: string[];
  /** One or two series; a legend appears for two. */
  series: LineSeries[];
  format: ValueFormat;
  /** A limit or threshold, drawn dashed and named at its end. */
  reference?: { value: number; label: string };
  /** An extra line per point for the tooltip and table, e.g. "4 companies reporting". */
  notes?: (string | null)[];
  emptyText: string;
  /** Plot height in pixels; the x-axis band is added below it. */
  height?: number;
  /** Keep zero on the value axis. */
  fromZero?: boolean;
};

const TOP = 12;
const AXIS_BAND = 24;
const END_SPACE = 60;
const LABEL_GAP = 76;
const TIP_WIDTH = 168;

/** Arrow keys step through the points; Home and End jump to the first and last. */
const KEY_MOVES: Record<string, (current: number, last: number) => number> = {
  ArrowLeft: (current) => current - 1,
  ArrowRight: (current) => current + 1,
  Home: () => 0,
  End: (_, last) => last,
};

/**
 * Line chart over evenly spaced periods: hairline grid, 2px lines, latest value labelled at
 * each line's end, a crosshair tooltip on hover and on arrow keys, and a table view. Drawn at
 * the container's real pixel width, so text never scales.
 */
export function LineChart({
  title,
  description,
  labels,
  series,
  format,
  reference,
  notes,
  emptyText,
  height = 168,
  fromZero = true,
}: Props) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const values = series.flatMap((x) => x.values).filter((v): v is number => v != null);
  const count = labels.length;
  const describe = (i: number) =>
    [labels[i], ...series.map((x) => `${x.name} ${formatValue(x.values[i] ?? null, format)}`), notes?.[i] ?? null]
      .filter(Boolean)
      .join(", ");

  const head = (
    <div className={s.head}>
      <div>
        <h3>{title}</h3>
        {description ? <p>{description}</p> : null}
      </div>
      {series.length > 1 ? (
        <ul className={s.legend} aria-label="Legend">
          {series.map((x) => (
            <li key={x.name}>
              <i className={`${s.keyLine} ${s[x.tone]}`} aria-hidden="true" />
              {x.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );

  if (values.length === 0) {
    return (
      <figure className={s.chart}>
        {head}
        <p className={s.empty}>{emptyText}</p>
      </figure>
    );
  }

  const ticks = niceTicks(
    Math.min(...values, ...(fromZero ? [0] : []), ...(reference ? [reference.value] : [])),
    Math.max(...values, ...(fromZero ? [0] : []), ...(reference ? [reference.value] : [])),
  );
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]!;
  const left = Math.max(...ticks.map((t) => formatTick(t, format).length)) * 7 + 10;
  const plotWidth = Math.max(40, width - left - END_SPACE);
  const x = (i: number) => (count === 1 ? left + plotWidth / 2 : left + (i / (count - 1)) * plotWidth);
  const y = (v: number) => TOP + (1 - (v - yMin) / (yMax - yMin)) * height;

  const paths = series.map((line) => {
    let d = "";
    let open = false;
    const isolated: number[] = [];
    line.values.forEach((v, i) => {
      if (v == null) {
        open = false;
        return;
      }
      d += `${open ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      if (line.values[i - 1] == null && line.values[i + 1] == null) isolated.push(i);
      open = true;
    });
    const last = line.values.reduce<number | null>((found, v, i) => (v != null ? i : found), null);
    return { line, d, isolated, last };
  });
  const endYs = paths.flatMap((p) => (p.last != null ? [y(p.line.values[p.last]!)] : []));
  const endLabelsFit = endYs.every((a, i) => endYs.every((b, j) => i === j || Math.abs(a - b) >= 14));

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = count === 1 ? 0 : (event.clientX - box.left - left) / plotWidth;
    setActive(Math.min(count - 1, Math.max(0, Math.round(ratio * (count - 1)))));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      setActive(null);
      return;
    }
    const move = KEY_MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    const next = Math.min(count - 1, Math.max(0, move(active ?? count - 1, count - 1)));
    setActive(next);
    setAnnouncement(describe(next));
  };

  const tipLeft = active != null ? x(active) : 0;
  const flip = tipLeft + 12 + TIP_WIDTH > width;

  return (
    <figure className={s.chart}>
      {head}
      <div
        ref={plotRef}
        className={s.plot}
        style={{ height: height + TOP + AXIS_BAND }}
        tabIndex={0}
        role="group"
        aria-label={`${title}. Use the arrow keys to read each point.`}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((a) => a ?? count - 1)}
        onBlur={() => setActive(null)}
      >
        {width > 0 ? (
          <svg
            width={width}
            height={height + TOP + AXIS_BAND}
            aria-hidden="true"
            onPointerMove={pick}
            onPointerLeave={() => setActive(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line className={t === 0 ? s.baseline : s.gridline} x1={left} x2={left + plotWidth} y1={y(t)} y2={y(t)} />
                <text className={s.tick} x={left - 8} y={y(t) + 4} textAnchor="end">
                  {formatTick(t, format)}
                </text>
              </g>
            ))}
            {labelIndexes(count, plotWidth, LABEL_GAP).map((i) => (
              <text
                key={i}
                className={s.tick}
                x={x(i)}
                y={TOP + height + 18}
                textAnchor={count === 1 ? "middle" : i === 0 ? "start" : i === count - 1 ? "end" : "middle"}
              >
                {labels[i]}
              </text>
            ))}
            {reference ? (
              <g>
                <line className={s.reference} x1={left} x2={left + plotWidth} y1={y(reference.value)} y2={y(reference.value)} />
                <text className={s.referenceLabel} x={left + plotWidth} y={y(reference.value) - 6} textAnchor="end">
                  {reference.label}
                </text>
              </g>
            ) : null}
            {active != null ? <line className={s.crosshair} x1={x(active)} x2={x(active)} y1={TOP} y2={TOP + height} /> : null}
            {paths.map(({ line, d, isolated, last }) => {
              const tone = line.tone === "primary" ? "Primary" : "Secondary";
              return (
                <g key={line.name}>
                  <path className={`${s.line} ${s[`line${tone}`]}`} d={d} />
                  {isolated.map((i) => (
                    <circle key={i} className={`${s.dot} ${s[`dot${tone}`]}`} cx={x(i)} cy={y(line.values[i]!)} r={4} />
                  ))}
                  {last != null ? (
                    <>
                      <circle className={`${s.dot} ${s[`dot${tone}`]}`} cx={x(last)} cy={y(line.values[last]!)} r={4} />
                      {endLabelsFit ? (
                        <text className={s.endLabel} x={x(last) + 8} y={y(line.values[last]!) + 4}>
                          {formatValue(line.values[last]!, format)}
                        </text>
                      ) : null}
                    </>
                  ) : null}
                  {active != null && line.values[active] != null ? (
                    <circle className={`${s.dot} ${s[`dot${tone}`]}`} cx={x(active)} cy={y(line.values[active]!)} r={5} />
                  ) : null}
                </g>
              );
            })}
          </svg>
        ) : null}
        {active != null && width > 0 ? (
          <div className={s.tooltip} style={{ left: flip ? tipLeft - 12 - TIP_WIDTH : tipLeft + 12, width: TIP_WIDTH }}>
            <span>{labels[active]}</span>
            {series.map((line) => (
              <span key={line.name} className={s.tipRow}>
                <i className={`${s.keyLine} ${s[line.tone]}`} aria-hidden="true" />
                <b>{formatValue(line.values[active] ?? null, format)}</b>
                <span>{line.name}</span>
              </span>
            ))}
            {notes?.[active] ? <span>{notes[active]}</span> : null}
          </div>
        ) : null}
        <p className="visually-hidden" aria-live="polite">
          {announcement}
        </p>
      </div>
      <details className={s.tableView}>
        <summary>Show table</summary>
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <caption className="visually-hidden">{title}</caption>
            <thead>
              <tr>
                <th scope="col">Period</th>
                {series.map((line) => (
                  <th key={line.name} scope="col" className={ui.num}>
                    {line.name}
                  </th>
                ))}
                {notes ? <th scope="col">Note</th> : null}
              </tr>
            </thead>
            <tbody>
              {labels.map((label, i) => (
                <tr key={`${label}-${i}`}>
                  <td>{label}</td>
                  {series.map((line) => (
                    <td key={line.name} className={ui.num}>
                      {formatValue(line.values[i] ?? null, format)}
                    </td>
                  ))}
                  {notes ? <td>{notes[i] ?? ""}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
