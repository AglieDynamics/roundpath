/**
 * HubSpot endpoints, OAuth scopes and record links. Pure, so the URLs are unit-tested.
 * CRM, pipeline, account and token calls use HubSpot's date-versioned API (2026-09); the
 * install (authorize) URL is not versioned.
 */

export const HUBSPOT_API_BASE = "https://api.hubapi.com";
const API_VERSION = "2026-09";
const AUTHORIZE_URL = "https://app.hubspot.com/oauth/authorize";
const DEFAULT_UI_DOMAIN = "app.hubspot.com";

/** Every scope is required: the HubSpot app's auth settings must list exactly these. */
export const HUBSPOT_SCOPES = [
  "crm.objects.deals.read",
  "crm.objects.deals.write",
  "crm.objects.companies.read",
  "crm.objects.companies.write",
  "crm.objects.contacts.write",
  "oauth",
] as const;

/** Where HubSpot sends the person back; register `${APP_URL}${HUBSPOT_CALLBACK_PATH}` in the app. */
export const HUBSPOT_CALLBACK_PATH = "/api/integrations/hubspot/callback";
export const HUBSPOT_START_PATH = "/api/integrations/hubspot/start";
/** The OAuth state cookie is only sent to the two routes under this path. */
export const HUBSPOT_ROUTES_PATH = "/api/integrations/hubspot";

export type HubspotObjectType = "companies" | "deals" | "contacts";

const crm = `/crm/objects/${API_VERSION}`;
const segment = (value: string) => encodeURIComponent(value);

export const hubspotPaths = {
  token: `/oauth/${API_VERSION}/token`,
  /** Revokes a refresh token, which ends the app's access to the account (RFC 7009 style form POST). */
  revokeToken: `/oauth/${API_VERSION}/token/revoke`,
  accountDetails: `/account-info/${API_VERSION}/details`,
  dealPipelines: `/crm/pipelines/${API_VERSION}/deals`,
  objects: (type: HubspotObjectType) => `${crm}/${type}`,
  object: (type: HubspotObjectType, id: string) => `${crm}/${type}/${segment(id)}`,
  search: (type: HubspotObjectType) => `${crm}/${type}/search`,
  batchUpsert: (type: HubspotObjectType) => `${crm}/${type}/batch/upsert`,
  /** Creates the default (unlabelled) association; calling it again changes nothing. */
  defaultAssociation: (fromType: HubspotObjectType, fromId: string, toType: HubspotObjectType, toId: string) =>
    `${crm}/${fromType}/${segment(fromId)}/associations/default/${toType}/${segment(toId)}`,
} as const;

/** The HubSpot install page: the person picks an account and approves RoundPath's scopes. */
export function authorizeUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const query = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: HUBSPOT_SCOPES.join(" "),
    state: input.state,
  });
  // URLSearchParams writes spaces as "+" (a literal "+" is already %2B); HubSpot documents %20.
  return `${AUTHORIZE_URL}?${query.toString().replace(/\+/g, "%20")}`;
}

const UI_DOMAIN = /^app(-[a-z0-9]+)?\.hubspot\.com$/;

/** HubSpot's own UI host for the account (app.hubspot.com, app-eu1.hubspot.com, ...). */
export function isHubspotUiDomain(value: string): boolean {
  return UI_DOMAIN.test(value);
}

/** The deal's page in HubSpot. Deals are object type 0-3. */
export function dealRecordUrl(input: { uiDomain: string | null; portalId: string; dealId: string }): string {
  const host = input.uiDomain && isHubspotUiDomain(input.uiDomain) ? input.uiDomain : DEFAULT_UI_DOMAIN;
  return `https://${host}/contacts/${segment(input.portalId)}/record/0-3/${segment(input.dealId)}`;
}
