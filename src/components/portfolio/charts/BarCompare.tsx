"use client";

import { useState } from "react";
import ui from "@/components/ui/ui.module.css";
import { money, multiple, percent } from "@/lib/format";
import type { ExposureRow } from "@/lib/portfolio/metrics";
import { multipleOnCost } from "@/lib/portfolio/positions-rules";
import s from "./charts.module.css";

/** Room kept beside each bar for its value label, so a full-length bar never pushes it out. */
const LABEL_SPACE = "76px";

/**
 * Cost against current value per group, as paired horizontal bars from one baseline. Cost
 * is the lighter companion bar, value the brand blue; both print their amount at the tip.
 * Hover or focus a row for its multiple and position count; the table view lists them all.
 */
export function BarCompare({
  title,
  description,
  rows,
  currency,
  emptyText,
}: {
  title: string;
  description?: string;
  rows: ExposureRow[];
  currency: string;
  emptyText: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(0, ...rows.flatMap((r) => [r.cost, r.value]));
  const width = (v: number) => `calc((100% - ${LABEL_SPACE}) * ${max > 0 ? v / max : 0})`;
  const totalValue = rows.reduce((sum, r) => sum + r.value, 0);

  return (
    <figure className={s.chart}>
      <div className={s.head}>
        <div>
          <h3>{title}</h3>
          {description ? <p>{description}</p> : null}
        </div>
        <ul className={s.legend} aria-label="Legend">
          <li>
            <i className={`${s.keySwatch} ${s.secondary}`} aria-hidden="true" />
            Cost
          </li>
          <li>
            <i className={`${s.keySwatch} ${s.primary}`} aria-hidden="true" />
            Value
          </li>
        </ul>
      </div>
      {rows.length === 0 ? (
        <p className={s.empty}>{emptyText}</p>
      ) : (
        <ul className={s.rows}>
          {rows.map((r) => {
            const summary = `${r.label}: cost ${money(r.cost, currency)}, value ${money(r.value, currency)}, ${multiple(multipleOnCost(r.value, r.cost))} on cost`;
            return (
              <li
                key={r.key}
                className={s.row}
                tabIndex={0}
                aria-label={summary}
                onPointerEnter={() => setActive(r.key)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(r.key)}
                onBlur={() => setActive(null)}
              >
                <span className={s.rowLabel} title={r.label}>
                  {r.label}
                </span>
                <span className={s.pair} aria-hidden="true">
                  <span className={s.bar}>
                    <i className={s.secondary} style={{ width: width(r.cost) }} data-empty={r.cost === 0} />
                    {money(r.cost, currency)}
                  </span>
                  <span className={s.bar}>
                    <i className={s.primary} style={{ width: width(r.value) }} data-empty={r.value === 0} />
                    <b>{money(r.value, currency)}</b>
                  </span>
                </span>
                {active === r.key ? (
                  <span className={`${s.tooltip} ${s.rowTip}`} aria-hidden="true">
                    <span>{r.label}</span>
                    <span className={s.tipRow}>
                      <b>{multiple(multipleOnCost(r.value, r.cost))}</b>
                      <span>on cost</span>
                    </span>
                    <span className={s.tipRow}>
                      <b>{percent(totalValue > 0 ? r.value / totalValue : null, { ratio: true, digits: 0 })}</b>
                      <span>of value</span>
                    </span>
                    <span className={s.tipRow}>
                      <b>{r.positions}</b>
                      <span>{r.positions === 1 ? "position" : "positions"}</span>
                    </span>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 ? (
        <details className={s.tableView}>
          <summary>Show table</summary>
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <caption className="visually-hidden">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col" className={ui.num}>
                    Cost
                  </th>
                  <th scope="col" className={ui.num}>
                    Value
                  </th>
                  <th scope="col" className={ui.num}>
                    Multiple
                  </th>
                  <th scope="col" className={ui.num}>
                    Positions
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td className={ui.num}>{money(r.cost, currency)}</td>
                    <td className={ui.num}>{money(r.value, currency)}</td>
                    <td className={ui.num}>{multiple(multipleOnCost(r.value, r.cost))}</td>
                    <td className={ui.num}>{r.positions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </figure>
  );
}
