/**
 * The figures frozen into LP reports: one set for the vehicle's quarterly letter and one per
 * LP for their capital account statement, built from the vehicle metrics (Fund page), the LP
 * ledger and founder updates. Pure: safe for client, server and tests.
 */
import { moneyExact, multiple } from "@/lib/format";
import type { NavLine, VehicleMetrics } from "@/lib/portfolio/metrics";
import { roundAmount } from "@/lib/portfolio/fx";
import {
  allocateNav,
  capitalAccount,
  lpMultiples,
  periodActivity,
  totalAccounts,
  type CapitalAccount,
  type LpFlow,
} from "./capital-account";
import { monthLabel, type ReportPeriod } from "./periods";
import type { PlaceholderFormat, ReportFigures, ReportKind } from "./template";

export const TOP_HOLDINGS = 5;
const HIGHLIGHT_MAX_CHARS = 400;

export type FiguresLp = { id: string; name: string; commitment: number; flows: LpFlow[] };
export type FiguresUpdate = { companyId: string; period: string; highlights: string | null };

export type FiguresInput = {
  vehicle: { name: string; currency: string };
  managerName: string;
  period: ReportPeriod;
  asOf: string;
  metrics: VehicleMetrics;
  /** Position id → its company, for grouping NAV lines into holdings. */
  companies: Map<string, { id: string; name: string }>;
  /** The vehicle's LPs with a commitment, each with their own ledger in this vehicle. */
  lps: FiguresLp[];
  /** Founder updates from the vehicle's companies. */
  updates: FiguresUpdate[];
};

export type Holding = { companyId: string; companyName: string; value: number; cost: number };

/** Active holdings grouped by company, largest value first. */
export function holdings(lines: readonly NavLine[], companies: FiguresInput["companies"]): Holding[] {
  const byCompany = new Map<string, Holding>();
  for (const line of lines) {
    if (line.status !== "active" || line.basis === "converted") continue;
    const company = companies.get(line.positionId) ?? { id: line.positionId, name: line.companyName };
    const row = byCompany.get(company.id) ?? { companyId: company.id, companyName: company.name, value: 0, cost: 0 };
    row.value = roundAmount(row.value + line.value);
    row.cost = roundAmount(row.cost + line.cost);
    byCompany.set(company.id, row);
  }
  return [...byCompany.values()].sort((a, b) => b.value - a.value || a.companyName.localeCompare(b.companyName));
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** "- Acme: €1,200,000.00 (2.40× cost)" lines for the largest holdings. */
export function topHoldingsText(rows: readonly Holding[], currency: string): string {
  if (rows.length === 0) return "No active holdings yet.";
  return rows
    .slice(0, TOP_HOLDINGS)
    .map((h) => `- ${h.companyName}: ${moneyExact(h.value, currency)}${h.cost > 0 ? ` (${multiple(h.value / h.cost)} cost)` : ""}`)
    .join("\n");
}

/** One line per company: highlights from its latest founder update sent for a month in the quarter. */
export function highlightsText(
  updates: readonly FiguresUpdate[],
  names: ReadonlyMap<string, string>,
  period: ReportPeriod,
): string {
  const latest = new Map<string, FiguresUpdate>();
  for (const update of updates) {
    if (!period.months.includes(update.period) || !update.highlights?.trim() || !names.has(update.companyId)) continue;
    const current = latest.get(update.companyId);
    if (!current || update.period > current.period) latest.set(update.companyId, update);
  }
  if (latest.size === 0) return "No founder updates with highlights this quarter.";
  return [...latest.values()]
    .map((u) => ({ name: names.get(u.companyId)!, update: u }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, update }) => `- ${name} (${monthLabel(update.period)}): ${oneLine(update.highlights!, HIGHLIGHT_MAX_CHARS)}`)
    .join("\n");
}

export type BuiltFigures = {
  letter: ReportFigures;
  statements: { lpId: string; lpName: string; figures: ReportFigures }[];
};

/** Fund-level figures shared by the letter and every statement, and each LP's own figures. */
export function buildFigures(input: FiguresInput): BuiltFigures {
  const { metrics, period, asOf, vehicle } = input;
  const accounts = input.lps.map((lp) => ({
    lp,
    account: capitalAccount(lp.commitment, lp.flows, asOf),
    activity: periodActivity(lp.flows, period.start, asOf),
  }));
  const totals = totalAccounts(accounts.map((a) => a.account));
  const navShares = allocateNav(
    metrics.nav,
    accounts.map((a) => ({ id: a.lp.id, paidIn: a.account.paidIn })),
  );
  const held = holdings(metrics.navLines, input.companies);
  const names = new Map([...input.companies.values()].map((c) => [c.id, c.name]));

  const letter: ReportFigures = {
    fund_name: vehicle.name,
    manager_name: input.managerName,
    period: period.label,
    period_end: period.end,
    as_of: asOf,
    currency: vehicle.currency,
    nav: metrics.nav,
    tvpi: metrics.net.tvpi,
    dpi: metrics.net.dpi,
    rvpi: metrics.net.rvpi,
    irr: metrics.net.irr,
    gross_irr: metrics.gross.irr,
    net_paid_in: metrics.net.paidIn,
    proceeds: metrics.net.distributed,
    total_commitments: totals.commitment,
    total_called: totals.called,
    called_pct: totals.commitment > 0 ? totals.called / totals.commitment : null,
    total_paid_in: totals.paidIn,
    total_unfunded: totals.unfunded,
    total_distributed: totals.distributed,
    period_called: roundAmount(accounts.reduce((s, a) => s + a.activity.called, 0)),
    period_distributed: roundAmount(accounts.reduce((s, a) => s + a.activity.distributed, 0)),
    holdings_count: held.length,
    top_holdings: topHoldingsText(held, vehicle.currency),
    company_highlights: highlightsText(input.updates, names, period),
  };

  const statements = accounts.map(({ lp, account, activity }) => {
    const share = navShares?.get(lp.id) ?? null;
    const multiples = lpMultiples(account, share?.navShare ?? null);
    return {
      lpId: lp.id,
      lpName: lp.name,
      figures: { ...letter, ...lpFigures(lp.name, account, activity, share, multiples) },
    };
  });
  return { letter, statements };
}

function lpFigures(
  name: string,
  account: CapitalAccount,
  activity: { called: number; distributed: number },
  share: { navShare: number; ratio: number } | null,
  multiples: { dpi: number | null; tvpi: number | null },
): ReportFigures {
  return {
    lp_name: name,
    lp_commitment: account.commitment,
    lp_called: account.called,
    lp_paid_in: account.paidIn,
    lp_outstanding: account.outstanding,
    lp_unfunded: account.unfunded,
    lp_distributed: account.distributed,
    lp_period_called: activity.called,
    lp_period_distributed: activity.distributed,
    lp_nav_share: share?.navShare ?? null,
    lp_nav_pct: share?.ratio ?? null,
    lp_dpi: multiples.dpi,
    lp_tvpi: multiples.tvpi,
  };
}

/** Report titles as shown in the archive, the portal and the PDF. */
export function reportTitle(kind: ReportKind, fundName: string, periodLabel: string, lpName: string | null): string {
  return kind === "quarterly_letter"
    ? `${fundName}: ${periodLabel} letter`
    : `${fundName}: ${periodLabel} capital account, ${lpName ?? "LP"}`;
}

export type FigureRow = { name: string; label: string; format: PlaceholderFormat; formula: string };

/** The key figures table printed with each kind of report, with how each figure is derived. */
export const FIGURE_TABLE: Record<ReportKind, readonly FigureRow[]> = {
  quarterly_letter: [
    { name: "nav", label: "Net asset value", format: "money", formula: "Each holding at its latest mark on or before the as-of date, or at cost" },
    { name: "tvpi", label: "Net TVPI", format: "multiple", formula: "(Proceeds + NAV) ÷ net paid-in" },
    { name: "dpi", label: "Net DPI", format: "multiple", formula: "Proceeds ÷ net paid-in" },
    { name: "rvpi", label: "Net RVPI", format: "multiple", formula: "NAV ÷ net paid-in" },
    { name: "irr", label: "Net IRR", format: "percent", formula: "XIRR over investments, fees, expenses and proceeds, with NAV last" },
    { name: "net_paid_in", label: "Net paid-in", format: "money", formula: "Investments + management fees + fund expenses" },
    { name: "proceeds", label: "Proceeds", format: "money", formula: "Proceeds from holdings" },
    { name: "total_commitments", label: "LP commitments", format: "money", formula: "Sum of LP commitments" },
    { name: "total_called", label: "Called from LPs", format: "money", formula: "Capital calls made (by call date) on or before the as-of date" },
    { name: "total_paid_in", label: "Paid in by LPs", format: "money", formula: "Capital calls received on or before the as-of date" },
    { name: "total_distributed", label: "Distributed to LPs", format: "money", formula: "Distributions paid on or before the as-of date" },
  ],
  capital_account: [
    { name: "lp_commitment", label: "Commitment", format: "money", formula: "The LP’s commitment to the vehicle" },
    { name: "lp_called", label: "Called", format: "money", formula: "Capital calls made (by call date) on or before the as-of date" },
    { name: "lp_paid_in", label: "Paid in", format: "money", formula: "Capital calls received on or before the as-of date" },
    { name: "lp_outstanding", label: "Outstanding", format: "money", formula: "Called minus paid in" },
    { name: "lp_unfunded", label: "Unfunded", format: "money", formula: "Commitment minus called" },
    { name: "lp_distributed", label: "Distributed", format: "money", formula: "Distributions paid on or before the as-of date" },
    { name: "lp_nav_share", label: "Share of NAV", format: "money", formula: "Vehicle NAV × the LP’s share of paid-in capital" },
    { name: "lp_nav_pct", label: "Share of paid-in capital", format: "percent", formula: "LP paid-in ÷ all LPs’ paid-in" },
    { name: "lp_dpi", label: "DPI", format: "multiple", formula: "Distributed ÷ paid in" },
    { name: "lp_tvpi", label: "TVPI", format: "multiple", formula: "(Distributed + share of NAV) ÷ paid in" },
  ],
};

/** A download filename from a report title: "northfield-i-q4-2026-letter.pdf". */
export function reportFilename(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return `${base || "report"}.pdf`;
}
