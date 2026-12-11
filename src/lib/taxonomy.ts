/** Shared labels and code lists. Safe to import from client and server code. */

export const SECTORS = [
  "AI",
  "Fintech",
  "Health & bio",
  "Climate & energy",
  "B2B software",
  "Consumer",
  "Crypto & Web3",
  "Deep tech & hardware",
  "Mobility",
  "Proptech",
  "Edtech",
  "Food & agri",
  "Marketplaces & commerce",
  "Media & gaming",
  "Cybersecurity",
  "Industry & logistics",
] as const;
export type Sector = (typeof SECTORS)[number];

export const COMPANY_STAGES = ["pre_seed", "seed", "series_a", "series_b", "series_c_plus", "growth"] as const;
export type CompanyStage = (typeof COMPANY_STAGES)[number];

export const COMPANY_STAGE_LABEL: Record<CompanyStage, string> = {
  pre_seed: "Pre-seed",
  seed: "Seed",
  series_a: "Series A",
  series_b: "Series B",
  series_c_plus: "Series C+",
  growth: "Growth",
};

/** Directory stage codes (source data) to labels. */
export const DIRECTORY_STAGE_LABEL: Record<string, string> = {
  P: "Pre-seed",
  S: "Seed",
  A: "Series A",
  B: "Series B",
  C: "Series C",
  D: "Series D+",
  E: "Early stage",
  L: "Late stage",
  G: "Growth",
  I: "Pre-IPO",
};

/** Which directory stage codes count as backing a given company stage. */
export const STAGE_TO_DIRECTORY_CODES: Record<CompanyStage, string[]> = {
  pre_seed: ["P", "E"],
  seed: ["S", "E"],
  series_a: ["A", "E"],
  series_b: ["B", "L"],
  series_c_plus: ["C", "D", "L", "G"],
  growth: ["G", "L", "I"],
};

export const RAISE_STAGES = [
  "target",
  "intro_requested",
  "deck_sent",
  "meeting",
  "diligence",
  "term_sheet",
  "committed",
  "passed",
] as const;
export type RaiseStage = (typeof RAISE_STAGES)[number];
export const RAISE_STAGE_LABEL: Record<RaiseStage, string> = {
  target: "Target",
  intro_requested: "Intro requested",
  deck_sent: "Deck sent",
  meeting: "Meeting",
  diligence: "Diligence",
  term_sheet: "Term sheet",
  committed: "Committed",
  passed: "Passed",
};

export const DEAL_STAGES = ["inbound", "screening", "diligence", "ic", "term_sheet", "closed", "passed"] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export const DEAL_STAGE_LABEL: Record<DealStage, string> = {
  inbound: "Inbound",
  screening: "Screening",
  diligence: "Diligence",
  ic: "IC",
  term_sheet: "Term sheet",
  closed: "Closed",
  passed: "Passed",
};

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "AED"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const GATES = [
  { id: "G1", name: "Scoping", role: "analyst", targetDays: 1 },
  { id: "G2", name: "Claims", role: "analyst", targetDays: 2 },
  { id: "G3", name: "Financial audit", role: "financial_modeller", targetDays: 2 },
  { id: "G4", name: "Valuation", role: "valuation_lead", targetDays: 1 },
  { id: "G5", name: "Recommendation", role: "partner", targetDays: 1 },
  { id: "G6", name: "Confidentiality", role: "partner", targetDays: 0 },
] as const;
export type GateId = (typeof GATES)[number]["id"];

export const STAFF_ROLE_LABEL = {
  analyst: "Analyst",
  financial_modeller: "Financial modeller",
  valuation_lead: "Valuation lead",
  partner: "Partner",
} as const;
