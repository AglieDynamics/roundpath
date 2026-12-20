import s from "./fund.module.css";

/** How the Fund page computes its metrics, in plain words. */
export function MethodNote() {
  return (
    <details className={s.method}>
      <summary>How these are calculated</summary>
      <ul>
        <li>
          Everything is computed from this vehicle’s ledger and marks, in its currency. Only settled entries dated today or
          earlier count. RoundPath records flows; it never holds or moves money.
        </li>
        <li>
          Net asset value (NAV) is each position’s latest mark on or before the date, converted at that mark’s FX rate, or its
          cost when it has no mark yet. Exits and write-offs close a position at zero; a converted SAFE or note passes its value
          to the equity position.
        </li>
        <li>Gross: paid-in is investments; distributed is proceeds.</li>
        <li>
          Net: paid-in adds management fees and fund expenses. Net figures are after fees and expenses and before carried
          interest.
        </li>
        <li>TVPI is (distributed + NAV) ÷ paid-in, DPI is distributed ÷ paid-in, and RVPI is NAV ÷ paid-in.</li>
        <li>
          IRR is the XIRR of the dated flows (actual/365), with NAV as a final inflow today. It stays blank until money has gone
          out and come back, or been marked, on a later date.
        </li>
        <li>LP capital calls and distributions are LP-level records: they show in the ledger but don’t enter these figures.</li>
      </ul>
    </details>
  );
}
