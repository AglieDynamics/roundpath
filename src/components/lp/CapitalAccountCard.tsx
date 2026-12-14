import type { ReactNode } from "react";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { DASH, moneyExact, multiple, percent } from "@/lib/format";
import type { CapitalAccount } from "@/lib/lp/capital-account";
import s from "./lp.module.css";

export type NavFacts = {
  navShare: number | null;
  /** Share of all LPs' paid-in capital (ratio). */
  ratio: number | null;
  tvpi: number | null;
  dpi: number | null;
  /** Where the NAV share comes from, e.g. "as of 13 Dec 2026" or "from the Q4 2026 statement". */
  source: string;
};

/** One capital account with how each figure is derived, so every number traces to its inputs. */
export function CapitalAccountCard({
  title,
  subtitle,
  currency,
  account,
  nav,
  actions,
}: {
  title: string;
  subtitle: string;
  currency: string;
  account: CapitalAccount;
  nav: NavFacts | null;
  actions?: ReactNode;
}) {
  const m = (value: number) => moneyExact(value, currency);
  const facts: { label: string; value: string; formula: string }[] = [
    { label: "Commitment", value: m(account.commitment), formula: "What the LP committed" },
    { label: "Called", value: m(account.called), formula: "Capital calls to date, received or not" },
    { label: "Paid in", value: m(account.paidIn), formula: "Capital calls received" },
    { label: "Outstanding", value: m(account.outstanding), formula: "Called minus paid in" },
    { label: "Unfunded", value: m(account.unfunded), formula: "Commitment minus called" },
    { label: "Distributed", value: m(account.distributed), formula: "Distributions paid" },
  ];
  if (account.declared > 0) facts.push({ label: "Declared", value: m(account.declared), formula: "Distributions declared, not yet paid" });
  if (nav) {
    facts.push(
      {
        label: "Share of NAV",
        value: nav.navShare == null ? DASH : m(nav.navShare),
        formula:
          nav.ratio == null
            ? `Not allocated yet: no paid-in capital (${nav.source})`
            : `${percent(nav.ratio, { ratio: true })} of paid-in capital × NAV, ${nav.source}`,
      },
      { label: "TVPI", value: multiple(nav.tvpi), formula: "(Distributed + share of NAV) ÷ paid in" },
      { label: "DPI", value: multiple(nav.dpi), formula: "Distributed ÷ paid in" },
    );
  }
  return (
    <section className={s.account} aria-label={`${title}: capital account`}>
      <div className={s.accountHead}>
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {actions}
      </div>
      <dl className={hs.facts}>
        {facts.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="num">
              {f.value}
              <span className={s.formula}>{f.formula}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
