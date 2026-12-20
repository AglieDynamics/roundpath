/**
 * The company behind RoundPath and the facts the privacy policy, terms and imprint are built
 * from. Before launch the owner replaces every value in [square brackets] (docs/DEPLOY.md,
 * step 1); the legal pages render from here, so nothing else needs editing. Safe for client
 * and server.
 */

export type LegalEntity = {
  /** Registered name with its legal form, e.g. "RoundPath GmbH". */
  name: string;
  /** Postal address, one line per entry. */
  address: readonly string[];
  /** The people who may act for the company (managing directors). */
  representedBy: string;
  /** Commercial register and number, e.g. "Amtsgericht München, HRB 000000"; null if not registered. */
  register: string | null;
  /** EU VAT identification number; null if the company has none. */
  vatId: string | null;
  email: string;
  /** Where privacy requests and data protection questions go. */
  privacyEmail: string;
  phone: string | null;
  /** Name and email of the data protection officer, when one is appointed. */
  dataProtectionOfficer: string | null;
  /** The data protection authority for the company's seat. */
  supervisoryAuthority: { name: string; url: string };
  /** The law that governs the terms, e.g. "German law". */
  governingLaw: string;
  /** Where disputes are heard, e.g. "the courts of Munich, Germany". */
  courts: string;
};

export const LEGAL_ENTITY: LegalEntity = {
  name: "[Company name and legal form]",
  address: ["[Street and number]", "[Postcode and city]", "[Country]"],
  representedBy: "[Managing director(s)]",
  register: "[Register court and number]",
  vatId: "[VAT ID]",
  email: "hello@roundpath.tech",
  privacyEmail: "privacy@roundpath.tech",
  phone: "[Phone number]",
  dataProtectionOfficer: null,
  supervisoryAuthority: { name: "[Data protection authority]", url: "https://edpb.europa.eu/about-edpb/about-edpb/members_en" },
  governingLaw: "[Governing law, e.g. German law]",
  courts: "[Courts, e.g. the courts of Munich, Germany]",
};

/** The day the legal pages last changed (YYYY-MM-DD). Update it with every change to them. */
export const LEGAL_LAST_UPDATED = "2026-12-14";

/** How long the database provider keeps restorable history, which bounds how long deleted data survives in backups. */
export const BACKUP_RETENTION_DAYS = 30;

/** The legal pages, for footers and menus. */
export const LEGAL_PAGES = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/imprint", label: "Imprint" },
] as const;

export type Processor = {
  name: string;
  /** What the provider does for RoundPath. */
  purpose: string;
  /** Where the data is processed, and the transfer safeguard for providers outside the EU. */
  location: string;
  /** Set for providers that only receive data once a person turns a feature on. */
  onlyWhen?: string;
};

/**
 * Providers that process personal data for RoundPath (the sub-processor list). Keep it in step
 * with docs/DEPLOY.md: the storage and email entries name the providers actually configured.
 */
export const PROCESSORS: readonly Processor[] = [
  {
    name: "Vercel Inc.",
    purpose: "Hosting and running the app",
    location: "Functions in Frankfurt, Germany; public pages served from Vercel’s global network. US company, EU-US Data Privacy Framework and standard contractual clauses.",
  },
  {
    name: "Neon Inc.",
    purpose: "Database",
    location: "Frankfurt, Germany (AWS eu-central-1). US company, standard contractual clauses.",
  },
  {
    name: "[Storage provider: Amazon Web Services EMEA SARL or Cloudflare, Inc.]",
    purpose: "Storing uploaded files",
    location: "[Frankfurt, Germany (eu-central-1), or Cloudflare R2 with EU jurisdiction]",
  },
  {
    name: "[Email provider]",
    purpose: "Sending account emails, invites and notifications",
    location: "[Where the provider processes email, and the safeguard if outside the EU]",
  },
  {
    name: "Stripe Payments Europe, Ltd.",
    purpose: "Payments, invoices and tax calculation",
    location: "Ireland, with Stripe group companies in the US under the EU-US Data Privacy Framework.",
  },
  {
    name: "Anthropic PBC",
    purpose: "Claude API: reading material and drafting evaluations",
    location: "United States, under standard contractual clauses. Anthropic does not train its models on API data.",
  },
  {
    name: "Google LLC",
    purpose: "Sign in with Google and Gmail outreach sync",
    location: "United States, EU-US Data Privacy Framework.",
    onlyWhen: "Only when you connect a Google account.",
  },
  {
    name: "Microsoft Ireland Operations Ltd.",
    purpose: "Sign in with Microsoft and Outlook outreach sync",
    location: "Ireland and the United States, EU-US Data Privacy Framework.",
    onlyWhen: "Only when you connect a Microsoft account.",
  },
  {
    name: "HubSpot, Inc.",
    purpose: "Deal sync for investor workspaces",
    location: "United States, EU-US Data Privacy Framework.",
    onlyWhen: "Only when your workspace connects HubSpot.",
  },
];
