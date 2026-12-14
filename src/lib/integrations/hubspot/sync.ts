import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { applications, deals, integrationRecords } from "@/db/schema";
import { hubspotPaths, type HubspotObjectType } from "./config";
import {
  RECORD_LOCAL_TYPE,
  findHubspotConnectionById,
  hubspotSession,
  recordSyncError,
  recordSyncSuccess,
  workspaceMaySync,
  type HubspotSession,
  type RecordRemoteType,
} from "./connection";
import { HubspotError, isTransient } from "./errors";
import { readAccountInfo, readSyncSettings, type SyncSettings } from "./mapping";
import { companyProperties, companySearchBody, contactUpsertBody, dealProperties, type DealForSync } from "./payloads";
import { crmObjectSchema, defaultAssociationResponseSchema, searchResponseSchema, upsertResponseSchema } from "./schemas";

/**
 * One-way sync of a deal to HubSpot: its company (matched by domain, or created), the deal
 * itself (created once, then updated) and, for a deal from an application, the founder as a
 * contact (matched by email), all associated with each other. HubSpot ids are remembered in
 * integration_records, saved as soon as each record exists so a retry never duplicates it.
 */

/** A deal edited while it was being sent is sent again, up to this many times per job. */
const MAX_PASSES = 3;

type LoadedDeal = DealForSync & { updatedAt: Date };

async function loadDealForSync(workspaceId: string, dealId: string): Promise<LoadedDeal | null> {
  const [row] = await getDb()
    .select({
      id: deals.id,
      companyName: deals.companyName,
      website: deals.website,
      domain: deals.domain,
      stage: deals.stage,
      roundSize: deals.roundSize,
      currency: deals.currency,
      dueDate: deals.dueDate,
      nextStep: deals.nextStep,
      notes: deals.notes,
      updatedAt: deals.updatedAt,
      founderName: applications.founderName,
      founderEmail: applications.founderEmail,
    })
    .from(deals)
    .leftJoin(applications, and(eq(applications.id, deals.applicationId), eq(applications.workspaceId, deals.workspaceId)))
    .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return null;
  const { founderName, founderEmail, ...deal } = row;
  return { ...deal, founder: founderName && founderEmail ? { name: founderName, email: founderEmail } : null };
}

async function knownRecords(connectionId: string, dealId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ remoteType: integrationRecords.remoteType, remoteId: integrationRecords.remoteId })
    .from(integrationRecords)
    .where(
      and(
        eq(integrationRecords.connectionId, connectionId),
        eq(integrationRecords.localType, RECORD_LOCAL_TYPE),
        eq(integrationRecords.localId, dealId),
      ),
    );
  return new Map(rows.map((row) => [row.remoteType, row.remoteId]));
}

async function remember(connectionId: string, dealId: string, remoteType: RecordRemoteType, remoteId: string): Promise<void> {
  const syncedAt = new Date();
  await getDb()
    .insert(integrationRecords)
    .values({ connectionId, localType: RECORD_LOCAL_TYPE, localId: dealId, remoteType, remoteId, syncedAt })
    .onConflictDoUpdate({
      target: [integrationRecords.connectionId, integrationRecords.localType, integrationRecords.localId, integrationRecords.remoteType],
      set: { remoteId, syncedAt },
    });
}

async function forgetDeal(connectionId: string, dealId: string): Promise<void> {
  await getDb()
    .delete(integrationRecords)
    .where(
      and(
        eq(integrationRecords.connectionId, connectionId),
        eq(integrationRecords.localType, RECORD_LOCAL_TYPE),
        eq(integrationRecords.localId, dealId),
      ),
    );
}

/** Null when HubSpot no longer has the record (deleted there), so the caller can create it again. */
async function unlessMissing<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof HubspotError && error.failure === "not_found") return null;
    throw error;
  }
}

function createObject(session: HubspotSession, type: HubspotObjectType, properties: Record<string, string>) {
  return session.request({ method: "POST", path: hubspotPaths.objects(type), body: { properties } }, crmObjectSchema);
}

/**
 * The deal's HubSpot company. Companies are shared CRM records, so RoundPath links to the one
 * with the same domain (or creates one) and doesn't edit it afterwards.
 */
async function syncCompany(session: HubspotSession, knownId: string | undefined, deal: DealForSync): Promise<string> {
  if (knownId) {
    const existing = await unlessMissing(session.request({ method: "GET", path: hubspotPaths.object("companies", knownId) }, crmObjectSchema));
    if (existing) return existing.id;
  }
  const properties = companyProperties(deal);
  if (properties.domain) {
    const found = await session.request(
      { method: "POST", path: hubspotPaths.search("companies"), body: companySearchBody(properties.domain) },
      searchResponseSchema,
    );
    const match = found.results[0];
    if (match) return match.id;
  }
  return (await createObject(session, "companies", properties)).id;
}

/** The deal itself: RoundPath owns its name, pipeline, stage, amount, close date and description. */
async function syncDealRecord(session: HubspotSession, knownId: string | undefined, deal: DealForSync, settings: SyncSettings, currencies: readonly string[]): Promise<string> {
  const properties = dealProperties(deal, settings, currencies);
  if (knownId) {
    const updated = await unlessMissing(
      session.request({ method: "PATCH", path: hubspotPaths.object("deals", knownId), body: { properties } }, crmObjectSchema),
    );
    if (updated) return updated.id;
  }
  return (await createObject(session, "deals", properties)).id;
}

async function syncFounder(session: HubspotSession, founder: NonNullable<DealForSync["founder"]>): Promise<string> {
  const result = await session.request(
    { method: "POST", path: hubspotPaths.batchUpsert("contacts"), body: contactUpsertBody(founder) },
    upsertResponseSchema,
  );
  const contact = result.results[0];
  if (!contact) {
    const reason = result.errors?.[0];
    throw new HubspotError("invalid", `contact upsert returned no record${reason ? ` (${reason.category ?? "error"}: ${reason.message.slice(0, 200)})` : ""}`);
  }
  return contact.id;
}

function associate(session: HubspotSession, from: HubspotObjectType, fromId: string, to: HubspotObjectType, toId: string) {
  return session.request({ method: "PUT", path: hubspotPaths.defaultAssociation(from, fromId, to, toId) }, defaultAssociationResponseSchema);
}

async function pushDeal(session: HubspotSession, connectionId: string, deal: DealForSync, settings: SyncSettings, currencies: readonly string[]): Promise<void> {
  const known = await knownRecords(connectionId, deal.id);
  const step = async (type: RecordRemoteType, sync: (knownId: string | undefined) => Promise<string>): Promise<string> => {
    const knownId = known.get(type);
    const id = await sync(knownId);
    if (id !== knownId) await remember(connectionId, deal.id, type, id);
    return id;
  };

  const companyId = await step("company", (knownId) => syncCompany(session, knownId, deal));
  const dealId = await step("deal", (knownId) => syncDealRecord(session, knownId, deal, settings, currencies));
  const founder = deal.founder;
  const contactId = founder ? await step("contact", () => syncFounder(session, founder)) : null;

  // Default associations are idempotent, so they are set on every sync: one removed in HubSpot comes back.
  await associate(session, "deals", dealId, "companies", companyId);
  if (contactId) {
    await associate(session, "deals", dealId, "contacts", contactId);
    await associate(session, "contacts", contactId, "companies", companyId);
  }
}

/**
 * Job body for hubspot.sync_deal. Does nothing when the connection is gone, needs a reconnect,
 * has no stage mapping yet or the plan no longer includes it. A deal deleted in RoundPath is
 * forgotten here and stays in HubSpot. Failures are saved on the connection in plain words;
 * those a retry can fix (rate limits, HubSpot outages, network) are thrown for the job queue.
 */
export async function syncDealToHubspot(connectionId: string, dealId: string): Promise<void> {
  const connection = await findHubspotConnectionById(connectionId);
  const settings = connection?.status === "active" ? readSyncSettings(connection.syncCursor) : null;
  if (!connection || !settings || !(await workspaceMaySync(connection.workspaceId))) return;

  const session = hubspotSession(connection);
  const { currencies } = readAccountInfo(connection.syncCursor);
  let deal = await loadDealForSync(connection.workspaceId, dealId);
  for (let pass = 1; deal; pass++) {
    try {
      await pushDeal(session, connection.id, deal, settings, currencies);
    } catch (error) {
      if (!(error instanceof HubspotError)) throw error;
      await recordSyncError(connection.id, `Couldn’t sync ${deal.companyName}: ${error.plain}`);
      if (isTransient(error.failure)) throw error;
      return;
    }
    const latest = await loadDealForSync(connection.workspaceId, dealId);
    if (latest && (latest.updatedAt.getTime() === deal.updatedAt.getTime() || pass >= MAX_PASSES)) break;
    deal = latest;
  }
  if (!deal) {
    await forgetDeal(connection.id, dealId);
    return;
  }
  await recordSyncSuccess(connection.id, new Date());
}
