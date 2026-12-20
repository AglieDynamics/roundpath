import ui from "@/components/ui/ui.module.css";
import { DASH } from "@/lib/format";
import type { HoldingsPreview as PreviewData } from "@/lib/portfolio/companies";
import s from "./holdings.module.css";

/**
 * The paywall preview for the holdings screens: the investor's own companies (or pipeline
 * deals) in the table the paid screen would show, with the figures still to come.
 */
export function HoldingsPreview({ preview, columns }: { preview: PreviewData; columns: string[] }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Preview of your holdings</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.companies.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 1} className={s.muted}>
                Companies you close in Deals, or add by hand, appear here with their figures.
              </td>
            </tr>
          ) : (
            preview.companies.map((c) => (
              <tr key={c.name}>
                <td>
                  <div className={s.cellMain}>
                    <b>{c.name}</b>
                    {c.detail ? <span className={s.sub}>{c.detail}</span> : null}
                  </div>
                </td>
                {columns.map((col) => (
                  <td key={col} className={s.muted}>
                    {DASH}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
