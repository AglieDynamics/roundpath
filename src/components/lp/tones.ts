import type { Tone } from "@/components/ui/Layout";
import type { OfferState, PortalState } from "@/lib/lp/rules";

export const PORTAL_TONE: Record<PortalState, Tone> = { active: "ok", invited: "accent", expired: "warn", none: "neutral" };
export const OFFER_TONE: Record<OfferState, Tone> = { open: "ok", past_deadline: "warn", closed: "neutral" };
