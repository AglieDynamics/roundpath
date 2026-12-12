import type { Tone } from "@/components/ui/Layout";
import type { UpdateStatus } from "@/lib/portfolio/updates-rules";
import { COMPANY_STAGE_LABEL, type CompanyStage } from "@/lib/taxonomy";

export const UPDATE_STATUS_TONE: Record<UpdateStatus, Tone> = {
  on_time: "ok",
  due: "neutral",
  overdue: "warn",
  off: "neutral",
};

/** "Fintech · Seed · Germany" from whichever of the three are set. */
export function companyMeta(company: { sector: string | null; stage: CompanyStage | null; country: string | null }): string {
  return [company.sector, company.stage ? COMPANY_STAGE_LABEL[company.stage] : null, company.country].filter(Boolean).join(" · ");
}
