/**
 * The IC memo document model. A memo is plain text written in the app: "# " starts the
 * title, "## " a section, "- " a bullet; blank lines separate paragraphs. The same model
 * feeds the PDF and Word exports. Pure; safe for client and server.
 */
import { date, DASH, money } from "@/lib/format";
import { COMPANY_STAGE_LABEL, DEAL_STAGE_LABEL, type CompanyStage, type DealStage } from "@/lib/taxonomy";

export const IC_MEMO_MAX = 50_000;

export const MEMO_FORMATS = ["pdf", "docx"] as const;
export type MemoFormat = (typeof MEMO_FORMATS)[number];

export function isMemoFormat(value: string): value is MemoFormat {
  return (MEMO_FORMATS as readonly string[]).includes(value);
}

export type MemoBlock =
  | { kind: "title"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullets"; items: string[] };

const BULLET = /^[-*•]\s+/;

/** Splits memo text into blocks. Consecutive text lines join into one paragraph. */
export function parseMemo(body: string): MemoBlock[] {
  const blocks: MemoBlock[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    if (bullets.length > 0) blocks.push({ kind: "bullets", items: bullets });
    paragraph = [];
    bullets = [];
  };

  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line === "") {
      flush();
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ kind: "heading", text: line.slice(3).trim() });
    } else if (line.startsWith("# ")) {
      flush();
      blocks.push({ kind: "title", text: line.slice(2).trim() });
    } else if (BULLET.test(line)) {
      if (paragraph.length > 0) flush();
      bullets.push(line.replace(BULLET, ""));
    } else {
      if (bullets.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks.filter((b) => (b.kind === "bullets" ? b.items.length > 0 : b.text !== ""));
}

export type MemoDealFacts = {
  companyName: string;
  website: string | null;
  companyStage: CompanyStage | null;
  sectors: readonly string[];
  country: string | null;
  roundSize: number | null;
  currency: string;
};

/** A starting memo with the deal's facts filled in and a prompt under each section. */
export function memoTemplate(deal: MemoDealFacts): string {
  const facts = [
    `- Stage: ${deal.companyStage ? COMPANY_STAGE_LABEL[deal.companyStage] : DASH}`,
    `- Sectors: ${deal.sectors.length > 0 ? deal.sectors.join(", ") : DASH}`,
    `- Country: ${deal.country ?? DASH}`,
    `- Round size: ${money(deal.roundSize, deal.currency)}`,
    ...(deal.website ? [`- Website: ${deal.website}`] : []),
  ];
  return [
    `# Investment memo: ${deal.companyName}`,
    "",
    "## Summary",
    "What the company does, why now, and what we propose.",
    "",
    "## Company",
    ...facts,
    "",
    "## Market",
    "Who buys, how many of them, and what they use today.",
    "",
    "## Team",
    "Founders, relevant experience and gaps to fill.",
    "",
    "## Traction",
    "Revenue, growth, customers and retention.",
    "",
    "## Terms",
    "Round size, valuation, our cheque and rights.",
    "",
    "## Risks",
    "What could go wrong, and what would change our mind.",
    "",
    "## Recommendation",
    "Invest, pass or revisit, and why.",
    "",
  ].join("\n");
}

export type MemoSignoff = { label: string; signedByName: string | null; signedAt: Date | null };

export type MemoDocument = {
  title: string;
  /** One line under the title: workspace, stage and export date. */
  subtitle: string;
  blocks: MemoBlock[];
  /** The diligence checklist as it stands at export, so the memo carries who signed what. */
  signoff: { label: string; status: string }[];
};

/** Everything an export renders. The first "# " line is the title; without one, a title is made. */
export function buildMemoDocument(input: {
  body: string;
  companyName: string;
  stage: DealStage;
  workspaceName: string;
  diligence: readonly MemoSignoff[];
  exportedAt: Date;
}): MemoDocument {
  const parsed = parseMemo(input.body);
  const first = parsed[0];
  const title = first?.kind === "title" ? first.text : `Investment memo: ${input.companyName}`;
  const blocks = first?.kind === "title" ? parsed.slice(1) : parsed;
  return {
    title,
    subtitle: `${input.workspaceName} · ${DEAL_STAGE_LABEL[input.stage]} · ${date(input.exportedAt)}`,
    blocks,
    signoff: input.diligence.map((item) => ({
      label: item.label,
      status: item.signedAt
        ? `Signed by ${item.signedByName ?? "a former member"} on ${date(item.signedAt)}`
        : "Not signed",
    })),
  };
}

/** "acme-ic-memo-2026-12-12.pdf" */
export function memoFilename(companyName: string, format: MemoFormat, today: string): string {
  const base =
    companyName
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "deal";
  return `${base}-ic-memo-${today}.${format}`;
}

/** Characters of Windows-1252 above ASCII that aren't in the Latin-1 block. */
const CP1252_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

/**
 * The PDF uses the standard Helvetica font, which only covers Windows-1252. Other characters
 * would print as garbage, so they become "?"; the Word export keeps the full text.
 */
export function pdfSafeText(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const latin = (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || code === 0x0a;
    out += latin || CP1252_EXTRA.has(ch) ? ch : ch === "\t" ? " " : "?";
  }
  return out;
}
