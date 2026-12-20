/**
 * Database rows to API resources. The same shapes go out in API responses and webhook
 * payloads. Pure: rows in, plain JSON out (dates as ISO strings).
 */
import type { applications, companyUpdates, deals, marks, positions, theses } from "@/db/schema";
import { readFitBreakdown } from "@/lib/intake/fit-score";
import type {
  ApplicationResource,
  CompanyUpdateResource,
  DealResource,
  MarkResource,
  PositionResource,
  ThesisResource,
  WebhookEndpointResource,
} from "./schemas";

type OrderState = NonNullable<ApplicationResource["evaluationOrder"]>["state"];

export function applicationResource(
  row: typeof applications.$inferSelect,
  order: { id: string; state: OrderState } | null,
): ApplicationResource {
  return {
    id: row.id,
    channel: row.channel,
    status: row.status,
    companyName: row.companyName,
    website: row.website,
    domain: row.domain,
    founderName: row.founderName,
    founderEmail: row.founderEmail,
    stage: row.stage,
    sectors: row.sectors,
    country: row.country,
    roundSize: row.roundSize,
    currency: row.currency,
    oneLiner: row.oneLiner,
    answers: row.answers,
    deckFileId: row.deckFileId,
    consentedFields: row.consentedFields,
    consentedAt: row.consentedAt.toISOString(),
    validation: row.validation,
    outOfThesis: row.outOfThesis,
    duplicateOfId: row.duplicateOfId,
    fitScore: row.fitScore,
    fitBreakdown: readFitBreakdown(row.fitBreakdown),
    scoringStatus: row.scoringStatus,
    scoringError: row.scoringError,
    scoredAt: row.scoredAt?.toISOString() ?? null,
    evaluationOrder: order,
    passReason: row.passReason,
    dealId: row.dealId,
    externalRef: row.externalRef,
    submittedAt: row.submittedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function dealResource(row: typeof deals.$inferSelect): DealResource {
  return {
    id: row.id,
    companyName: row.companyName,
    website: row.website,
    stage: row.stage,
    companyStage: row.companyStage,
    sectors: row.sectors,
    country: row.country,
    roundSize: row.roundSize,
    currency: row.currency,
    source: row.source,
    fitScore: row.fitScore,
    applicationId: row.applicationId,
    nextStep: row.nextStep,
    dueDate: row.dueDate,
    passReason: row.passReason,
    notes: row.notes,
    stageChangedAt: row.stageChangedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export function markResource(row: typeof marks.$inferSelect): MarkResource {
  return {
    id: row.id,
    positionId: row.positionId,
    markedOn: row.markedOn,
    value: row.value,
    method: row.method,
    fxRate: row.fxRate,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

export function positionResource(
  row: typeof positions.$inferSelect,
  companyName: string,
  history: readonly (typeof marks.$inferSelect)[],
): PositionResource {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    companyId: row.companyId,
    companyName,
    instrument: row.instrument,
    status: row.status,
    currency: row.currency,
    investedOn: row.investedOn,
    cost: row.cost,
    ownershipPct: row.ownershipPct,
    shares: row.shares,
    valuationCap: row.valuationCap,
    discountPct: row.discountPct,
    notes: row.notes,
    marks: history.map(markResource),
    createdAt: row.createdAt.toISOString(),
  };
}

export function companyUpdateResource(row: typeof companyUpdates.$inferSelect): CompanyUpdateResource {
  return {
    id: row.id,
    companyId: row.companyId,
    period: row.period,
    currency: row.currency,
    mrr: row.mrr,
    burn: row.burn,
    cash: row.cash,
    runwayMonths: row.runwayMonths,
    headcount: row.headcount,
    highlights: row.highlights,
    asks: row.asks,
    submittedAt: row.submittedAt.toISOString(),
  };
}

/** The thesis as the API shows it; an investor without one gets every criterion open. */
export function thesisResource(row: typeof theses.$inferSelect | null): ThesisResource {
  return {
    stages: row?.stages ?? [],
    sectors: row?.sectors ?? [],
    countries: row?.countries ?? [],
    currency: row?.currency ?? "EUR",
    roundMin: row?.roundMin ?? null,
    roundMax: row?.roundMax ?? null,
    chequeMin: row?.chequeMin ?? null,
    chequeMax: row?.chequeMax ?? null,
    canLead: row?.canLead ?? false,
    capacityPerRound: row?.capacityPerRound ?? null,
    weeklyDigest: row?.weeklyDigest ?? true,
  };
}


export function webhookEndpointResource(endpoint: {
  id: string;
  url: string;
  events: WebhookEndpointResource["events"];
  active: boolean;
  createdAt: Date;
}): WebhookEndpointResource {
  return { id: endpoint.id, url: endpoint.url, events: endpoint.events, active: endpoint.active, createdAt: endpoint.createdAt.toISOString() };
}
