import "server-only";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { headers } from "next/headers";
import { getDb, type Tx } from "@/db";
import {
  applications,
  companyUpdates,
  deals,
  marks,
  portfolioCompanies,
  positions,
  theses,
  vehicles,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import { randomToken } from "@/lib/crypto";
import { clientIp } from "@/lib/http";
import { enqueueScoring } from "@/lib/intake/scoring";
import { thesisMisses } from "@/lib/intake/validation";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";
import { slugify } from "@/lib/slug";
import { auditAs, type Actor } from "./actor";
import { revokeTestKeys } from "./keys";
import { SAMPLE_APPLICATIONS, SAMPLE_CONSENTED_FIELDS, SAMPLE_LABEL, SAMPLE_PORTFOLIO, SAMPLE_THESIS } from "./sandbox-samples";

/**
 * The API sandbox: a test workspace (sandboxOf = the investor's workspace) with the same
 * members and clearly labelled sample data. Test keys act on it only; it is never billed.
 */

export type Sandbox = { id: string; slug: string; name: string };

export async function findSandbox(ownerWorkspaceId: string): Promise<Sandbox | null> {
  const [row] = await getDb()
    .select({ id: workspaces.id, slug: workspaces.slug, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.sandboxOf, ownerWorkspaceId))
    .limit(1);
  return row ?? null;
}

/** The workspace a sandbox belongs to, or null when the workspace isn't a sandbox. */
export async function sandboxOwner(workspaceId: string): Promise<Sandbox | null> {
  const child = alias(workspaces, "child");
  const [row] = await getDb()
    .select({ id: workspaces.id, slug: workspaces.slug, name: workspaces.name })
    .from(child)
    .innerJoin(workspaces, eq(workspaces.id, child.sandboxOf))
    .where(eq(child.id, workspaceId))
    .limit(1);
  return row ?? null;
}

/**
 * For the API and webhook settings actions: an owner of an investor workspace whose plan has
 * the API (never a sandbox itself), plus the audit actor for their changes.
 */
export async function authorizeDeveloperSettings(slug: string): Promise<{ ctx: WorkspaceContext; actor: Actor & { actorId: string } }> {
  const ctx = await authorizeWorkspace(slug, { role: "owner", feature: "api" });
  if (ctx.workspace.kind !== "investor") throw new AuthorizationError("API keys and webhooks belong to investor workspaces.");
  if (await sandboxOwner(ctx.workspace.id)) {
    throw new AuthorizationError("Manage keys and webhooks from the main workspace, not its sandbox.");
  }
  const h = await headers();
  return { ctx, actor: { actorType: "user", actorId: ctx.user.id, ip: clientIp(h), userAgent: h.get("user-agent") } };
}

async function freeSlug(tx: Tx, base: string): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const candidate = i === 0 ? base : `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    const [taken] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, candidate)).limit(1);
    if (!taken) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedSamples(tx: Tx, sandboxId: string, now: Date): Promise<string[]> {
  await tx.insert(theses).values({
    workspaceId: sandboxId,
    ...SAMPLE_THESIS,
    stages: [...SAMPLE_THESIS.stages],
    sectors: [...SAMPLE_THESIS.sectors],
    countries: [...SAMPLE_THESIS.countries],
  });

  const applicationIds: string[] = [];
  for (const sample of SAMPLE_APPLICATIONS) {
    const founderEmail = `founder@${sample.domain}`;
    const misses = thesisMisses(SAMPLE_THESIS, { ...sample, founderEmail });
    const [row] = await tx
      .insert(applications)
      .values({
        workspaceId: sandboxId,
        channel: "api",
        status: sample.status,
        companyName: sample.companyName,
        website: `https://${sample.domain}`,
        domain: sample.domain,
        founderName: sample.founderName,
        founderEmail,
        stage: sample.stage,
        sectors: sample.sectors,
        country: sample.country,
        roundSize: sample.roundSize,
        currency: sample.currency,
        oneLiner: sample.oneLiner,
        consentedFields: [...SAMPLE_CONSENTED_FIELDS],
        consentedAt: now,
        validation: [
          { check: "required_fields", ok: true, message: "Every required field is filled in" },
          { check: "file_type", ok: false, message: `${SAMPLE_LABEL}: no deck attached` },
          { check: "domain_resolves", ok: false, message: `${SAMPLE_LABEL}: .example domains never resolve` },
          { check: "email_domain", ok: true, message: `Email is on ${sample.domain}` },
          { check: "duplicate", ok: true, message: "First application from this domain" },
          misses.length === 0
            ? { check: "thesis", ok: true, message: "Fits the thesis" }
            : { check: "thesis", ok: false, message: misses.join("; ") },
        ],
        outOfThesis: misses.length > 0,
        passReason: sample.passReason,
        externalRef: `sample-${sample.domain.split(".")[0]}`,
      })
      .returning({ id: applications.id });
    if (!row) throw new Error("Sample application insert returned no row");
    applicationIds.push(row.id);
  }

  const p = SAMPLE_PORTFOLIO;
  const [vehicle] = await tx
    .insert(vehicles)
    .values({ workspaceId: sandboxId, name: p.vehicle.name, kind: "fund", currency: p.vehicle.currency, vintage: p.vehicle.vintage })
    .returning({ id: vehicles.id });
  const [company] = await tx
    .insert(portfolioCompanies)
    .values({ workspaceId: sandboxId, ...p.company, updateSlug: randomToken(16), updatesEnabled: false })
    .returning({ id: portfolioCompanies.id });
  if (!vehicle || !company) throw new Error("Sample portfolio insert returned no row");
  const [position] = await tx
    .insert(positions)
    .values({ workspaceId: sandboxId, vehicleId: vehicle.id, companyId: company.id, currency: p.vehicle.currency, notes: SAMPLE_LABEL, ...p.position })
    .returning({ id: positions.id });
  if (!position) throw new Error("Sample position insert returned no row");
  await tx.insert(marks).values(p.marks.map((m) => ({ positionId: position.id, ...m })));
  await tx.insert(companyUpdates).values({ companyId: company.id, currency: p.vehicle.currency, submittedByEmail: p.company.founderEmail, ...p.update });
  await tx.insert(deals).values({
    workspaceId: sandboxId,
    ...p.deal,
    domain: new URL(p.deal.website).hostname,
    stage: "inbound",
    position: 1,
    source: "api",
  });
  return applicationIds;
}

/**
 * Creates the sandbox with the owner workspace's members and sample data, then scores the
 * sample applications with the real scoring job. Returns the existing sandbox if there is one.
 */
export async function createSandbox(owner: { id: string; name: string; slug: string }, actor: Actor & { actorId: string }): Promise<Sandbox> {
  const existing = await findSandbox(owner.id);
  if (existing) return existing;
  const now = new Date();
  const { sandbox, applicationIds } = await getDb().transaction(async (tx) => {
    // Serialises sandbox creation per workspace, so two clicks make one sandbox.
    await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, owner.id)).for("update");
    const [already] = await tx
      .select({ id: workspaces.id, slug: workspaces.slug, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.sandboxOf, owner.id))
      .limit(1);
    if (already) return { sandbox: already, applicationIds: [] };

    const name = `${owner.name} sandbox`;
    const slug = await freeSlug(tx, `${slugify(owner.slug).slice(0, 32)}-sandbox`);
    const [created] = await tx
      .insert(workspaces)
      .values({ name, slug, kind: "investor", sandboxOf: owner.id, createdBy: actor.actorId })
      .returning({ id: workspaces.id, slug: workspaces.slug, name: workspaces.name });
    if (!created) throw new Error("Sandbox insert returned no row");
    const members = await tx
      .select({ userId: workspaceMembers.userId, role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, owner.id));
    await tx.insert(workspaceMembers).values(members.map((m) => ({ workspaceId: created.id, ...m })));
    const ids = await seedSamples(tx, created.id, now);
    await auditAs(actor, { workspaceId: owner.id, action: "sandbox.create", targetType: "workspace", targetId: created.id }, tx);
    return { sandbox: created, applicationIds: ids };
  });
  for (const id of applicationIds) await enqueueScoring(id);
  return sandbox;
}

/** Deletes the sandbox and everything in it, and revokes the test keys that acted on it. */
export async function deleteSandbox(ownerWorkspaceId: string, actor: Actor): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx.delete(workspaces).where(eq(workspaces.sandboxOf, ownerWorkspaceId)).returning({ id: workspaces.id });
    if (!row) return false;
    await revokeTestKeys(tx, ownerWorkspaceId);
    await auditAs(actor, { workspaceId: ownerWorkspaceId, action: "sandbox.delete", targetType: "workspace", targetId: row.id }, tx);
    return true;
  });
}
