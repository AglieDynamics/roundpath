/**
 * What RoundPath sends to HubSpot for a deal: the company, the deal and the founder as a
 * contact. Only pipeline facts go out (name, domain, amount, stage, close date, next step and
 * a short excerpt of the notes): never decks, scorecards, memos or diligence. Fields that are
 * empty in RoundPath are left out, so they never clear what someone typed in HubSpot. Pure,
 * so the payloads are unit-tested.
 */
import { moneyExact } from "@/lib/format";
import { domainFromWebsite } from "@/lib/portfolio/deals-rules";
import type { DealStage } from "@/lib/taxonomy";
import type { SyncSettings } from "./mapping";

export type FounderForSync = { name: string; email: string };

export type DealForSync = {
  id: string;
  companyName: string;
  website: string | null;
  domain: string | null;
  stage: DealStage;
  roundSize: number | null;
  currency: string;
  dueDate: string | null;
  nextStep: string | null;
  notes: string | null;
  founder: FounderForSync | null;
};

type Properties = Record<string, string>;

export const NOTES_EXCERPT_MAX = 500;
const NEXT_STEP_MAX = 300;

function clip(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

/** The company's web domain as HubSpot keys companies: "acme.com", no scheme or "www.". */
export function companyDomain(deal: Pick<DealForSync, "domain" | "website">): string | null {
  const domain = deal.domain?.trim().toLowerCase().replace(/^www\./, "");
  return domain || domainFromWebsite(deal.website);
}

export function companyProperties(deal: DealForSync): Properties {
  const domain = companyDomain(deal);
  return { name: deal.companyName, ...(domain ? { domain } : {}) };
}

/** Finds an existing HubSpot company with the same domain. */
export function companySearchBody(domain: string) {
  return {
    filterGroups: [{ filters: [{ propertyName: "domain", operator: "EQ", value: domain }] }],
    properties: ["name", "domain"],
    limit: 1,
  };
}

/**
 * HubSpot shows close dates in the account's time zone; noon UTC keeps the calendar day the
 * same everywhere from UTC-11 to UTC+11.
 */
export function closeDateValue(day: string): string {
  return `${day}T12:00:00.000Z`;
}

/** True when the HubSpot account can hold an amount in this currency. */
export function currencySupported(currency: string, currencies: readonly string[]): boolean {
  return currencies.includes(currency.toUpperCase());
}

/**
 * Next step, a short excerpt of the notes and, when HubSpot can't hold the deal's currency,
 * the round size in words (so the amount is never shown in the wrong currency).
 */
export function dealDescription(deal: DealForSync, roundInWords: boolean): string | null {
  const lines: string[] = [];
  if (deal.nextStep?.trim()) lines.push(`Next step: ${clip(deal.nextStep, NEXT_STEP_MAX)}`);
  if (deal.notes?.trim()) lines.push(clip(deal.notes, NOTES_EXCERPT_MAX));
  if (roundInWords && deal.roundSize != null) lines.push(`Round size: ${moneyExact(deal.roundSize, deal.currency)}`);
  return lines.length > 0 ? lines.join("\n\n") : null;
}

export function dealProperties(deal: DealForSync, settings: SyncSettings, currencies: readonly string[]): Properties {
  const amountFits = deal.roundSize != null && currencySupported(deal.currency, currencies);
  const description = dealDescription(deal, deal.roundSize != null && !amountFits);
  return {
    dealname: deal.companyName,
    pipeline: settings.pipelineId,
    dealstage: settings.stages[deal.stage],
    ...(amountFits ? { amount: String(deal.roundSize), deal_currency_code: deal.currency.toUpperCase() } : {}),
    ...(deal.dueDate ? { closedate: closeDateValue(deal.dueDate) } : {}),
    ...(description ? { description } : {}),
  };
}

/** "Ada Lovelace" → Ada / Lovelace; "Jan van der Berg" → Jan / van der Berg; one word is a first name. */
export function splitName(name: string): { firstname: string; lastname: string | null } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const [firstname = "", ...rest] = parts;
  return { firstname, lastname: rest.length > 0 ? rest.join(" ") : null };
}

/** Creates the founder's contact, or updates the one with the same email. */
export function contactUpsertBody(founder: FounderForSync) {
  const email = founder.email.trim().toLowerCase();
  const { firstname, lastname } = splitName(founder.name);
  return {
    inputs: [
      {
        idProperty: "email",
        id: email,
        properties: { email, ...(firstname ? { firstname } : {}), ...(lastname ? { lastname } : {}) },
      },
    ],
  };
}
