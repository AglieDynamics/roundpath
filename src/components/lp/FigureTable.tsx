import ui from "@/components/ui/ui.module.css";
import { date } from "@/lib/format";
import { FIGURE_TABLE } from "@/lib/lp/figures";
import { formatFigure, type ReportFigures, type ReportKind } from "@/lib/lp/template";
import s from "./lp.module.css";

/** The frozen key figures of a report, each with how it was derived. */
export function FigureTable({ kind, figures }: { kind: ReportKind; figures: ReportFigures }) {
  const currency = typeof figures.currency === "string" ? figures.currency : "EUR";
  const asOf = typeof figures.as_of === "string" ? figures.as_of : null;
  return (
    <div className={ui.tableWrap}>
      <table className={`${ui.table} ${s.rowHeads}`}>
        <caption className="visually-hidden">Key figures{asOf ? ` as of ${date(asOf)}` : ""}</caption>
        <thead>
          <tr>
            <th scope="col">Figure{asOf ? ` (as of ${date(asOf)})` : ""}</th>
            <th scope="col" className={ui.num}>
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {FIGURE_TABLE[kind].map((row) => (
            <tr key={row.name}>
              <th scope="row">
                {row.label}
                <span className={s.formula}>{row.formula}</span>
              </th>
              <td className={ui.num}>{formatFigure(row.format, figures[row.name], currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
