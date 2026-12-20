/**
 * Sample records for an investor's API sandbox. Every record says it is sample data in its own
 * content, uses reserved `.example` domains (which never resolve or receive email), and exists
 * only in the sandbox workspace. Pure.
 */
import { BASE_FIELDS } from "@/lib/intake/fields";
import type { FitThesis } from "@/lib/intake/fit-score";
import type { CompanyStage, Currency, Sector } from "@/lib/taxonomy";

export const SAMPLE_LABEL = "Sample data for API testing";

export type SampleApplication = {
  companyName: string;
  domain: string;
  founderName: string;
  stage: CompanyStage;
  sectors: Sector[];
  country: string;
  roundSize: number;
  currency: Currency;
  oneLiner: string;
  status: "new" | "screening" | "passed";
  passReason: string | null;
};

export const SAMPLE_APPLICATIONS: readonly SampleApplication[] = [
  {
    companyName: "Sample: Lumen Grid",
    domain: "lumengrid.example",
    founderName: "Sample Founder One",
    stage: "seed",
    sectors: ["Climate & energy"],
    country: "Germany",
    roundSize: 2_500_000,
    currency: "EUR",
    oneLiner: `${SAMPLE_LABEL}. Battery storage that shifts solar power into the evening peak.`,
    status: "new",
    passReason: null,
  },
  {
    companyName: "Sample: Ledgerly",
    domain: "ledgerly.example",
    founderName: "Sample Founder Two",
    stage: "pre_seed",
    sectors: ["Fintech", "B2B software"],
    country: "France",
    roundSize: 800_000,
    currency: "EUR",
    oneLiner: `${SAMPLE_LABEL}. Month-end close for small finance teams, done in a day.`,
    status: "new",
    passReason: null,
  },
  {
    companyName: "Sample: Fernway Health",
    domain: "fernway.example",
    founderName: "Sample Founder Three",
    stage: "series_a",
    sectors: ["Health & bio"],
    country: "United Kingdom",
    roundSize: 9_000_000,
    currency: "GBP",
    oneLiner: `${SAMPLE_LABEL}. Remote monitoring for patients after heart surgery.`,
    status: "screening",
    passReason: null,
  },
  {
    companyName: "Sample: Crate & Kiln",
    domain: "cratekiln.example",
    founderName: "Sample Founder Four",
    stage: "growth",
    sectors: ["Consumer"],
    country: "United States",
    roundSize: 40_000_000,
    currency: "USD",
    oneLiner: `${SAMPLE_LABEL}. Direct-to-consumer homeware with its own kilns.`,
    status: "passed",
    passReason: "Sample pass reason: later stage than the sample thesis.",
  },
];

/** Consent as the hosted form would have stored it, for every base field. */
export const SAMPLE_CONSENTED_FIELDS: readonly string[] = BASE_FIELDS.map((f) => f.key);

export const SAMPLE_THESIS: FitThesis = {
  stages: ["pre_seed", "seed", "series_a"],
  sectors: ["Climate & energy", "Fintech", "B2B software", "Health & bio"],
  countries: ["Germany", "France", "United Kingdom", "Netherlands"],
  currency: "EUR",
  roundMin: 500_000,
  roundMax: 10_000_000,
  chequeMin: 250_000,
  chequeMax: 2_000_000,
  canLead: true,
};

type SamplePortfolio = {
  vehicle: { name: string; currency: Currency; vintage: number };
  company: { name: string; website: string; sector: Sector; stage: CompanyStage; country: string; founderEmail: string };
  position: { instrument: "equity"; cost: number; ownershipPct: number; investedOn: string };
  marks: { markedOn: string; value: number; method: "cost" | "last_priced_round"; note: string }[];
  update: {
    period: string;
    mrr: number;
    burn: number;
    cash: number;
    runwayMonths: number;
    headcount: number;
    highlights: string;
    asks: string;
  };
  deal: {
    companyName: string;
    website: string;
    companyStage: CompanyStage;
    sectors: Sector[];
    country: string;
    roundSize: number;
    notes: string;
  };
};

export const SAMPLE_PORTFOLIO: SamplePortfolio = {
  vehicle: { name: "Sample Fund I", currency: "EUR", vintage: 2024 },
  company: {
    name: "Sample: Orbit Freight",
    website: "https://orbitfreight.example",
    sector: "Industry & logistics",
    stage: "seed",
    country: "Netherlands",
    founderEmail: "founder@orbitfreight.example",
  },
  position: { instrument: "equity", cost: 500_000, ownershipPct: 6.5, investedOn: "2025-03-14" },
  marks: [
    { markedOn: "2025-03-14", value: 500_000, method: "cost", note: `${SAMPLE_LABEL}: marked at cost.` },
    { markedOn: "2026-06-30", value: 1_150_000, method: "last_priced_round", note: `${SAMPLE_LABEL}: Series A priced round.` },
  ],
  update: {
    period: "2026-11",
    mrr: 182_000,
    burn: 240_000,
    cash: 3_100_000,
    runwayMonths: 12.9,
    headcount: 24,
    highlights: `${SAMPLE_LABEL}. Signed two port operators; MRR up 9% on the month.`,
    asks: `${SAMPLE_LABEL}. Intros to freight forwarders in Hamburg.`,
  },
  deal: {
    companyName: "Sample: Tidewater Robotics",
    website: "https://tidewater.example",
    companyStage: "seed",
    sectors: ["Deep tech & hardware"],
    country: "Netherlands",
    roundSize: 3_000_000,
    notes: `${SAMPLE_LABEL}. Underwater hull-cleaning robots for container ships.`,
  },
};
