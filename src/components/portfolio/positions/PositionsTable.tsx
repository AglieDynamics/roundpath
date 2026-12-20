import Link from "next/link";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date, money, multiple, percent } from "@/lib/format";
import { needsFx } from "@/lib/portfolio/fx";
import type { PositionRow } from "@/lib/portfolio/positions";
import { INSTRUMENT_LABEL, MARK_METHOD_LABEL, POSITION_STATUS_LABEL } from "@/lib/portfolio/positions-rules";
import { PositionManager } from "./PositionManager";
import type { CompanyOption, VehicleOption } from "./PositionForm";
import { STATUS_TONE, positionValuation } from "./position-display";
import s from "./holdings.module.css";

export type PositionsTableEdit = { slug: string; vehicles: VehicleOption[]; companies: CompanyOption[]; canEdit: boolean };

/**
 * One row per holding: vehicle, instrument and status, cost, ownership, latest mark with its
 * method and date, and the multiple on cost. `edit` adds the Open button for each position.
 */
export function PositionsTable({
  slug,
  rows,
  edit,
  caption,
}: {
  slug: string;
  rows: PositionRow[];
  edit?: PositionsTableEdit;
  caption: string;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Instrument</th>
            <th scope="col">Invested</th>
            <th scope="col" className={ui.num}>
              Cost
            </th>
            <th scope="col" className={ui.num}>
              Ownership
            </th>
            <th scope="col" className={ui.num}>
              Latest mark
            </th>
            <th scope="col" className={ui.num}>
              Multiple
            </th>
            {edit ? (
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const { mark, cost, value, multiple: onCost } = positionValuation(p);
            const fx = needsFx(p.currency, p.vehicleCurrency);
            return (
              <tr key={p.id}>
                <td>
                  <div className={s.cellMain}>
                    <Link href={`/w/${slug}/portfolio/companies/${p.companyId}`}>{p.companyName}</Link>
                    <span className={s.sub}>{p.vehicleName}</span>
                  </div>
                </td>
                <td>
                  <div className={s.stackCell}>
                    <span>{INSTRUMENT_LABEL[p.instrument]}</span>
                    {p.status !== "active" ? <Pill tone={STATUS_TONE[p.status]}>{POSITION_STATUS_LABEL[p.status]}</Pill> : null}
                  </div>
                </td>
                <td className="num">{date(p.investedOn)}</td>
                <td>
                  <div className={s.numCell}>
                    <span className="num">{money(p.cost, p.currency)}</span>
                    {fx ? <span className={`${s.sub} num`}>{money(cost, p.vehicleCurrency)}</span> : null}
                  </div>
                </td>
                <td className={ui.num}>{percent(p.ownershipPct, { digits: 2 })}</td>
                <td>
                  <div className={s.numCell}>
                    {mark ? (
                      <>
                        <span className="num">{mark.method === "exited" ? "Realised" : money(value, p.vehicleCurrency)}</span>
                        <span className={s.sub}>
                          {MARK_METHOD_LABEL[mark.method]} · {date(mark.markedOn)}
                        </span>
                      </>
                    ) : p.status === "converted" ? (
                      <span className={s.muted}>Converted</span>
                    ) : (
                      <>
                        <span className="num">{money(value, p.vehicleCurrency)}</span>
                        <span className={s.sub}>At cost, no mark yet</span>
                      </>
                    )}
                  </div>
                </td>
                <td className={ui.num}>{multiple(onCost)}</td>
                {edit ? (
                  <td className={s.actionsCell}>
                    <PositionManager
                      slug={edit.slug}
                      position={p}
                      vehicles={edit.vehicles}
                      companies={edit.companies}
                      canEdit={edit.canEdit}
                    />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
