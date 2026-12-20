import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { theses } from "@/db/schema";
import type { FitThesis } from "./fit-score";

/**
 * The workspace's thesis as scoring and submission checks read it, or null when there is none
 * or it says nothing about stage, sector, place, round or cheque (so nothing is judged).
 */
export async function loadThesisForIntake(workspaceId: string): Promise<FitThesis | null> {
  const [row] = await getDb().select().from(theses).where(eq(theses.workspaceId, workspaceId)).limit(1);
  if (!row) return null;
  const hasCriteria =
    row.stages.length > 0 ||
    row.sectors.length > 0 ||
    row.countries.length > 0 ||
    row.roundMin !== null ||
    row.roundMax !== null ||
    row.chequeMin !== null ||
    row.chequeMax !== null;
  if (!hasCriteria) return null;
  return {
    stages: row.stages,
    sectors: row.sectors,
    countries: row.countries,
    currency: row.currency,
    roundMin: row.roundMin,
    roundMax: row.roundMax,
    chequeMin: row.chequeMin,
    chequeMax: row.chequeMax,
    canLead: row.canLead,
  };
}
