import { ButtonLink } from "@/components/ui/Button";
import { findHubspotDealUrl } from "@/lib/integrations/hubspot/connection";
import s from "./hubspot.module.css";

/**
 * "View in HubSpot" for a deal that has been synced; renders nothing otherwise. Server
 * component: render it inside the deal page's Suspense boundary.
 */
export async function HubspotDealLink({ workspaceId, dealId }: { workspaceId: string; dealId: string }) {
  const href = await findHubspotDealUrl(workspaceId, dealId);
  if (!href) return null;
  return (
    <ButtonLink href={href} variant="secondary" size="small" target="_blank" rel="noopener noreferrer" className={s.external}>
      View in HubSpot
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
      </svg>
      <span className="visually-hidden"> (opens in a new tab)</span>
    </ButtonLink>
  );
}
