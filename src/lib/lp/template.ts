/**
 * LP letter and capital account statement templates: the {{placeholders}} each kind can use,
 * the default text, rendering against frozen figures and the block structure shared by the
 * on-screen preview and the PDF. Pure: safe for client, server and tests.
 */
import { DASH, date, moneyExact, multiple, percent } from "@/lib/format";

export const REPORT_KINDS = ["quarterly_letter", "capital_account"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_KIND_LABEL: Record<ReportKind, string> = {
  quarterly_letter: "Quarterly letter",
  capital_account: "Capital account statement",
};

export function isReportKind(value: string): value is ReportKind {
  return (REPORT_KINDS as readonly string[]).includes(value);
}

/** How a figure is shown: money in the vehicle currency, a multiple, a ratio as a percent, a date or text. */
export type PlaceholderFormat = "text" | "money" | "multiple" | "percent" | "date" | "list";

export type Placeholder = {
  name: string;
  format: PlaceholderFormat;
  description: string;
  /** Statement placeholders describe one LP and only exist in capital account statements. */
  scope: "fund" | "lp";
};

/** Every placeholder, documented. Values are frozen into each report's figures when it is generated. */
export const PLACEHOLDERS: readonly Placeholder[] = [
  { name: "fund_name", format: "text", scope: "fund", description: "The vehicle’s name." },
  { name: "manager_name", format: "text", scope: "fund", description: "Your workspace name, used to sign off." },
  { name: "period", format: "text", scope: "fund", description: "The quarter, e.g. Q4 2026." },
  { name: "period_end", format: "date", scope: "fund", description: "Last day of the quarter." },
  { name: "as_of", format: "date", scope: "fund", description: "Date the figures are taken at: the quarter end, or the day generated while the quarter runs." },
  { name: "currency", format: "text", scope: "fund", description: "The vehicle currency." },
  { name: "nav", format: "money", scope: "fund", description: "Net asset value: each holding at its latest mark on or before the as-of date, or at cost." },
  { name: "tvpi", format: "multiple", scope: "fund", description: "Net TVPI from the Fund page: (proceeds + NAV) ÷ (investments + fees + expenses)." },
  { name: "dpi", format: "multiple", scope: "fund", description: "Net DPI from the Fund page: proceeds ÷ (investments + fees + expenses)." },
  { name: "rvpi", format: "multiple", scope: "fund", description: "Net RVPI from the Fund page: NAV ÷ (investments + fees + expenses)." },
  { name: "irr", format: "percent", scope: "fund", description: "Net IRR from the Fund page (XIRR over the ledger, NAV as the final inflow)." },
  { name: "gross_irr", format: "percent", scope: "fund", description: "Gross IRR from the Fund page (investments and proceeds only)." },
  { name: "total_commitments", format: "money", scope: "fund", description: "All LP commitments to the vehicle." },
  { name: "total_called", format: "money", scope: "fund", description: "Capital called from LPs to date, received or not." },
  { name: "called_pct", format: "percent", scope: "fund", description: "Capital called ÷ commitments." },
  { name: "total_paid_in", format: "money", scope: "fund", description: "Capital calls received to date." },
  { name: "total_unfunded", format: "money", scope: "fund", description: "Commitments not yet called." },
  { name: "total_distributed", format: "money", scope: "fund", description: "Distributions paid to LPs to date." },
  { name: "period_called", format: "money", scope: "fund", description: "Capital called during the quarter." },
  { name: "period_distributed", format: "money", scope: "fund", description: "Distributions paid during the quarter." },
  { name: "holdings_count", format: "text", scope: "fund", description: "Active holdings in the vehicle." },
  { name: "top_holdings", format: "list", scope: "fund", description: "The five largest active holdings by value, with their multiple on cost." },
  { name: "company_highlights", format: "list", scope: "fund", description: "Highlights from the latest founder update each company sent during the quarter." },
  { name: "lp_name", format: "text", scope: "lp", description: "The LP’s name." },
  { name: "lp_commitment", format: "money", scope: "lp", description: "The LP’s commitment to the vehicle." },
  { name: "lp_called", format: "money", scope: "lp", description: "Capital called from the LP to date, received or not." },
  { name: "lp_paid_in", format: "money", scope: "lp", description: "The LP’s capital calls received to date." },
  { name: "lp_outstanding", format: "money", scope: "lp", description: "Called from the LP and not yet received." },
  { name: "lp_unfunded", format: "money", scope: "lp", description: "The LP’s commitment not yet called." },
  { name: "lp_distributed", format: "money", scope: "lp", description: "Distributions paid to the LP to date." },
  { name: "lp_period_called", format: "money", scope: "lp", description: "Capital called from the LP during the quarter." },
  { name: "lp_period_distributed", format: "money", scope: "lp", description: "Distributions paid to the LP during the quarter." },
  { name: "lp_nav_share", format: "money", scope: "lp", description: "The LP’s share of NAV, allocated pro rata to paid-in capital." },
  { name: "lp_nav_pct", format: "percent", scope: "lp", description: "The LP’s paid-in capital ÷ all LPs’ paid-in capital: the basis of the NAV share." },
  { name: "lp_dpi", format: "multiple", scope: "lp", description: "The LP’s distributions ÷ their paid-in capital." },
  { name: "lp_tvpi", format: "multiple", scope: "lp", description: "(The LP’s distributions + NAV share) ÷ their paid-in capital." },
];

/** The placeholders a kind of report can use: statements add the LP's own figures. */
export function placeholdersFor(kind: ReportKind): readonly Placeholder[] {
  return kind === "capital_account" ? PLACEHOLDERS : PLACEHOLDERS.filter((p) => p.scope === "fund");
}

export const DEFAULT_TEMPLATES: Record<ReportKind, string> = {
  quarterly_letter: `Dear investors,

This is our {{period}} letter for {{fund_name}}. Figures are as of {{as_of}}.

## Performance
Net asset value stands at {{nav}}. Net TVPI is {{tvpi}}, DPI {{dpi}} and RVPI {{rvpi}}, for a net IRR of {{irr}}.

## Capital
LPs have committed {{total_commitments}}. We have called {{total_called}} ({{called_pct}} of commitments) and distributed {{total_distributed}}. This quarter we called {{period_called}} and distributed {{period_distributed}}.

## Largest holdings
{{top_holdings}}

## From our companies
{{company_highlights}}

Your capital account statement for {{period}} is in the LP portal.

{{manager_name}}`,
  capital_account: `Dear {{lp_name}},

This statement shows your capital account in {{fund_name}} for {{period}}, as of {{as_of}}.

You have paid in {{lp_paid_in}} of your {{lp_commitment}} commitment and received {{lp_distributed}} in distributions. Your share of net asset value is {{lp_nav_share}}, which puts your TVPI at {{lp_tvpi}}.

Your share of net asset value is allocated pro rata to paid-in capital. Capital calls and distributions are recorded by {{manager_name}}; RoundPath keeps the records and never holds or moves money.

{{manager_name}}`,
};

/** Frozen figures of a generated report: raw numbers and text, keyed by placeholder name. */
export type ReportFigures = Record<string, number | string | null>;

const TOKEN = /\{\{([^{}]*)\}\}/g;

/** Placeholder names a body uses, in order of first use, trimmed as written. */
export function placeholdersIn(body: string): string[] {
  const seen = new Set<string>();
  for (const match of body.matchAll(TOKEN)) seen.add(match[1]!.trim());
  return [...seen];
}

/** Placeholders the body uses that this kind of report doesn't have. */
export function unknownPlaceholders(kind: ReportKind, body: string): string[] {
  const allowed = new Set(placeholdersFor(kind).map((p) => p.name));
  return placeholdersIn(body).filter((name) => !allowed.has(name));
}

/** One figure as display text, in the vehicle currency. Missing figures show an en dash. */
export function formatFigure(format: PlaceholderFormat, value: number | string | null | undefined, currency: string): string {
  if (value == null || value === "") return DASH;
  switch (format) {
    case "money":
      return typeof value === "number" ? moneyExact(value, currency) : value;
    case "multiple":
      return typeof value === "number" ? multiple(value) : value;
    case "percent":
      return typeof value === "number" ? percent(value, { ratio: true }) : value;
    case "date":
      return date(String(value));
    case "text":
    case "list":
      return String(value);
  }
}

export type RenderResult = {
  text: string;
  /** Placeholders that aren't defined for this kind: left in the text as written, never blanked. */
  unknown: string[];
};

/** Fills a template from frozen figures. The vehicle currency comes from the `currency` figure. */
export function renderTemplate(kind: ReportKind, body: string, figures: ReportFigures): RenderResult {
  const allowed = new Map(placeholdersFor(kind).map((p) => [p.name, p]));
  const currency = typeof figures.currency === "string" ? figures.currency : "EUR";
  const unknown = new Set<string>();
  const text = body.replace(TOKEN, (whole, raw: string) => {
    const name = raw.trim();
    const placeholder = allowed.get(name);
    if (!placeholder) {
      unknown.add(name);
      return whole;
    }
    return formatFigure(placeholder.format, figures[name], currency);
  });
  return { text, unknown: [...unknown] };
}

// ---------- blocks ----------

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullets"; items: string[] };

/**
 * Splits rendered text into headings ("## " lines), bullet lists ("- " lines) and paragraphs
 * (separated by a blank line; single line breaks inside a paragraph are kept as spaces).
 */
export function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    if (bullets.length > 0) blocks.push({ kind: "bullets", items: bullets });
    paragraph = [];
    bullets = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line === "") {
      flush();
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ kind: "heading", text: line.slice(3).trim() });
    } else if (line.startsWith("- ")) {
      if (paragraph.length > 0) {
        blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
        paragraph = [];
      }
      bullets.push(line.slice(2).trim());
    } else {
      if (bullets.length > 0) {
        blocks.push({ kind: "bullets", items: bullets });
        bullets = [];
      }
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** Largest template body accepted, in characters. */
export const TEMPLATE_MAX_LENGTH = 20_000;
