import Link from "next/link";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { DASH, money, percent } from "@/lib/format";
import type { LpAccountRow, VehicleAccounts } from "@/lib/lp/lps";
import { PORTAL_STATE_LABEL, type PortalState } from "@/lib/lp/rules";
import s from "./lp.module.css";
import { PORTAL_TONE } from "./tones";

/** One vehicle's LP capital accounts with the vehicle totals. Amounts in the vehicle currency. */
export function AccountsTable({
  slug,
  accounts,
  portal,
}: {
  slug: string;
  accounts: VehicleAccounts;
  portal: Map<string, PortalState>;
}) {
  const { currency, name } = accounts.vehicle;
  const m = (value: number | null) => money(value, currency);
  // The total is what the rows share between them: NAV is split by paid-in capital, so before
  // anyone has paid in no LP has a share and the total is blank too (the vehicle NAV is above).
  const shares = accounts.rows.flatMap((r) => (r.navShare == null ? [] : [r.navShare]));
  const navShared = shares.length > 0 ? shares.reduce((sum, share) => sum + share, 0) : null;
  const row = (r: LpAccountRow) => {
    const state = portal.get(r.lpId) ?? "none";
    return (
      <tr key={r.lpId}>
        <td>
          <div className={hs.cellMain}>
            <Link href={`/w/${slug}/portfolio/lps/${r.lpId}`}>{r.lpName}</Link>
            <span>
              <Pill tone={PORTAL_TONE[state]}>{PORTAL_STATE_LABEL[state]}</Pill>
            </span>
          </div>
        </td>
        <td className={ui.num}>{m(r.account.commitment)}</td>
        <td className={ui.num}>{m(r.account.called)}</td>
        <td className={ui.num}>
          <div className={hs.numCell}>
            <span>{m(r.account.paidIn)}</span>
            {r.account.outstanding > 0 ? <span className={hs.sub}>{m(r.account.outstanding)} outstanding</span> : null}
          </div>
        </td>
        <td className={ui.num}>{m(r.account.distributed)}</td>
        <td className={ui.num}>{m(r.account.unfunded)}</td>
        <td className={ui.num}>
          <div className={hs.numCell}>
            <span>{r.navShare == null ? DASH : m(r.navShare)}</span>
            {r.navRatio != null ? <span className={hs.sub}>{percent(r.navRatio, { ratio: true })} of paid-in</span> : null}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Capital accounts in {name}</caption>
        <thead>
          <tr>
            <th scope="col">LP</th>
            <th scope="col" className={ui.num}>
              Commitment
            </th>
            <th scope="col" className={ui.num}>
              Called
            </th>
            <th scope="col" className={ui.num}>
              Paid in
            </th>
            <th scope="col" className={ui.num}>
              Distributed
            </th>
            <th scope="col" className={ui.num}>
              Unfunded
            </th>
            <th scope="col" className={ui.num}>
              NAV share
            </th>
          </tr>
        </thead>
        <tbody>{accounts.rows.map(row)}</tbody>
        <tfoot className={s.totals}>
          <tr>
            <th scope="row">All LPs</th>
            <td className={ui.num}>{m(accounts.totals.commitment)}</td>
            <td className={ui.num}>{m(accounts.totals.called)}</td>
            <td className={ui.num}>{m(accounts.totals.paidIn)}</td>
            <td className={ui.num}>{m(accounts.totals.distributed)}</td>
            <td className={ui.num}>{m(accounts.totals.unfunded)}</td>
            <td className={ui.num}>{navShared == null ? DASH : m(navShared)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
