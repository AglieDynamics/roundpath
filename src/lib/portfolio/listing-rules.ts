/**
 * Sourcing listings: what a founder can publish, the founder's live preview, and the notes a
 * listing leaves on a deal when an investor adds it to their pipeline. Pure; safe for client and server.
 */
import { z } from "zod";
import { date, integer, money, parseAmount } from "@/lib/format";
import { optionalAmount, optionalText, optionalWebsite, requiredText } from "@/lib/raise/input";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES, SECTORS, type CompanyStage } from "@/lib/taxonomy";

export const LISTING_NAME_MAX = 120;
export const ONE_LINER_MAX = 160;
export const TRACTION_MAX = 600;
export const MAX_LISTING_SECTORS = 3;
const TEAM_SIZE_MAX = 100_000;

const unique = (values: readonly string[]) => new Set(values).size === values.length;

const teamSize = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const n = Number(v.replace(/[,\s]/g, ""));
    if (!Number.isInteger(n) || n < 1 || n > TEAM_SIZE_MAX) {
      ctx.addIssue({ code: "custom", message: "Use a whole number such as 8" });
      return z.NEVER;
    }
    return n;
  });

/** The listing form as typed. The deck and country are checked against the workspace and directory by the action. */
export const listingInputSchema = z.object({
  name: requiredText(LISTING_NAME_MAX, "Add your company name"),
  oneLiner: requiredText(ONE_LINER_MAX, "Say what you do in one line"),
  stage: z.enum(COMPANY_STAGES, "Pick your stage"),
  country: optionalText(80),
  roundSize: optionalAmount,
  currency: z.enum(CURRENCIES, "Pick a currency"),
  sectors: z
    .array(z.enum(SECTORS))
    .min(1, "Pick at least one sector")
    .max(MAX_LISTING_SECTORS, `Pick up to ${MAX_LISTING_SECTORS} sectors`)
    .refine(unique, "Pick each sector once"),
  traction: optionalText(TRACTION_MAX),
  teamSize,
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Use an email address investors can reach, such as founders@acme.com")),
  website: optionalWebsite,
  deckId: z
    .literal("")
    .transform(() => null)
    .or(z.uuid("Pick one of your decks")),
});

export type ListingInput = z.input<typeof listingInputSchema>;

/** What investors see of a listing (also the founder's live preview). */
export type ListingView = {
  workspaceId: string;
  name: string;
  oneLiner: string;
  stage: CompanyStage;
  country: string | null;
  roundSize: number | null;
  currency: string;
  sectors: string[];
  traction: string | null;
  teamSize: number | null;
  contactEmail: string;
  website: string | null;
  hasDeck: boolean;
  publishedAt: Date | null;
};

/** Notes a Sourcing deal starts with, so the pipeline keeps what the listing said that day. */
export function dealNotesFromListing(listing: ListingView, addedOn: Date): string {
  return [
    `Added from Sourcing on ${date(addedOn)}.`,
    "",
    listing.oneLiner,
    ...(listing.traction ? ["", `Traction: ${listing.traction}`] : []),
    "",
    `Stage: ${COMPANY_STAGE_LABEL[listing.stage]}`,
    `Round: ${money(listing.roundSize, listing.currency)}`,
    ...(listing.teamSize !== null ? [`Team: ${integer(listing.teamSize)}`] : []),
    `Contact: ${listing.contactEmail}`,
  ].join("\n");
}

/**
 * The founder's live preview from the form as typed: blank fields show their placeholder and
 * values that don't parse yet are left out, so the card never shows something invalid.
 */
export function listingPreview(
  draft: ListingInput,
  listing: { workspaceId: string; publishedAt: Date | null },
): ListingView {
  const roundSize = parseAmount(draft.roundSize);
  const team = Number(draft.teamSize.replace(/[,\s]/g, ""));
  const website = optionalWebsite.safeParse(draft.website);
  return {
    workspaceId: listing.workspaceId,
    name: draft.name.trim() || "Your company",
    oneLiner: draft.oneLiner.trim() || "Your one-line pitch",
    stage: draft.stage,
    country: draft.country.trim() || null,
    roundSize: roundSize !== null && roundSize >= 0 ? roundSize : null,
    currency: draft.currency,
    sectors: draft.sectors,
    traction: draft.traction.trim() || null,
    teamSize: draft.teamSize.trim() !== "" && Number.isInteger(team) && team > 0 && team <= TEAM_SIZE_MAX ? team : null,
    contactEmail: draft.contactEmail.trim(),
    website: website.success ? website.data : null,
    hasDeck: draft.deckId !== "",
    publishedAt: listing.publishedAt,
  };
}
