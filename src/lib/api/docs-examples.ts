/**
 * Copy-ready curl examples and the webhook verification snippet for the developer docs in
 * Settings. Request bodies here are checked against the API's own schemas in the tests, so
 * the docs can't drift from what the API accepts. Pure.
 */
import { BASE_FIELDS } from "@/lib/intake/fields";
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, SIGNATURE_TOLERANCE_SECONDS } from "@/lib/webhooks/signing";

export const KEY_VARIABLE = "ROUNDPATH_API_KEY";

/** Example ids, shown as shell variables in paths. */
const EXAMPLE_IDS = {
  vehicleId: "3f0c2a5e-8b1d-4c7a-9e2f-6d4b1a0c9e11",
  companyId: "7a9e4c21-5d3b-4f6a-8c1e-2b0d9f7a6e33",
};

const consentedAt = "2026-12-01T09:30:00Z";

const applicationFields = {
  companyName: "Example Robotics",
  website: "https://example.com",
  founderName: "Ana Lima",
  founderEmail: "ana@example.com",
  stage: "seed",
  sectors: ["AI", "Industry & logistics"],
  country: "Germany",
  roundSize: 1500000,
  currency: "EUR",
  oneLiner: "Robots that sort parcels in regional depots.",
  consent: { fields: BASE_FIELDS.map((f) => f.key), at: consentedAt },
  externalRef: "crm-48213",
};

/** Request bodies used in the examples, keyed by the schema each one must satisfy. */
export const EXAMPLE_BODIES = {
  applicationJson: { ...applicationFields, deckUrl: "https://example.com/decks/example-robotics.pdf" },
  applicationMultipartData: applicationFields,
  statusUpdate: { status: "passed", reason: "Too early for our fund", founderMessage: "Hi Ana, thank you for applying. We are passing for now." },
  thesis: {
    stages: ["pre_seed", "seed"],
    sectors: ["AI", "Fintech"],
    countries: ["Germany", "France"],
    currency: "EUR",
    roundMin: 500000,
    roundMax: 3000000,
    chequeMin: 100000,
    chequeMax: 750000,
    canLead: true,
    capacityPerRound: 20,
    weeklyDigest: true,
  },
  deal: {
    companyName: "Example Robotics",
    website: "https://example.com",
    stage: "screening",
    companyStage: "seed",
    sectors: ["AI"],
    country: "Germany",
    roundSize: 1500000,
    currency: "EUR",
    nextStep: "Partner call",
  },
  position: {
    vehicleId: EXAMPLE_IDS.vehicleId,
    companyId: EXAMPLE_IDS.companyId,
    instrument: "equity",
    currency: "EUR",
    investedOn: "2026-11-20",
    cost: 500000,
    ownershipPct: 6.5,
  },
  mark: { markedOn: "2026-12-31", value: 750000, method: "last_priced_round", note: "Series A at a higher price" },
  webhook: { url: "https://hooks.example.com/roundpath", events: ["application.submitted", "application.scored"] },
};

export type ApiExample = { id: string; request: string; title: string; description: string; code: string };

type CurlOptions = { method?: "POST" | "PUT" | "PATCH" | "DELETE"; json?: unknown; parts?: string[] };

function curl(url: string, opts: CurlOptions = {}): string {
  const lines = [opts.method ? `curl -X ${opts.method} "${url}"` : `curl "${url}"`, `  -H "Authorization: Bearer $${KEY_VARIABLE}"`];
  if (opts.json !== undefined) {
    lines.push(`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(opts.json, null, 2)}'`);
  }
  for (const part of opts.parts ?? []) lines.push(`  -F '${part}'`);
  return lines.join(" \\\n");
}

/** Every documented call, against the given base URL (e.g. https://roundpath.tech/api/v1). */
export function apiExamples(baseUrl: string): ApiExample[] {
  const b = baseUrl.replace(/\/+$/, "");
  return [
    {
      id: "list-applications",
      request: "GET /applications",
      title: "List new applications scoring 60 or more",
      description: "Filters: status, scoreMin, scoreMax, stage, sector, submittedAfter, submittedBefore (YYYY-MM-DD).",
      code: curl(`${b}/applications?status=new&scoreMin=60&limit=25`),
    },
    {
      id: "get-application",
      request: "GET /applications/{id}",
      title: "Get one application",
      description: "Includes the submission checks, the fit score with its breakdown and the scorecard order’s state.",
      code: curl(`${b}/applications/$APPLICATION_ID`),
    },
    {
      id: "create-application-file",
      request: "POST /applications",
      title: "Submit an application with the deck file",
      description: "multipart/form-data: the fields as JSON in the data part, the PDF (up to 50 MB) in the deck part.",
      code: curl(`${b}/applications`, {
        method: "POST",
        parts: [`data=${JSON.stringify(EXAMPLE_BODIES.applicationMultipartData)};type=application/json`, "deck=@deck.pdf;type=application/pdf"],
      }),
    },
    {
      id: "create-application-url",
      request: "POST /applications",
      title: "Submit an application with a deck URL",
      description: "We fetch the PDF once over https, up to 50 MB. Consent lists every field you send, with the time the founder agreed.",
      code: curl(`${b}/applications`, { method: "POST", json: EXAMPLE_BODIES.applicationJson }),
    },
    {
      id: "update-status",
      request: "PATCH /applications/{id}/status",
      title: "Change an application’s status",
      description: "screening, diligence, passed (with a reason) or invested. founderMessage is optional and emailed to the founder.",
      code: curl(`${b}/applications/$APPLICATION_ID/status`, { method: "PATCH", json: EXAMPLE_BODIES.statusUpdate }),
    },
    {
      id: "rescore",
      request: "POST /applications/{id}/rescore",
      title: "Score an application again",
      description: "Orders a new scorecard and recomputes the fit score.",
      code: curl(`${b}/applications/$APPLICATION_ID/rescore`, { method: "POST" }),
    },
    {
      id: "get-thesis",
      request: "GET /thesis",
      title: "Read your thesis",
      description: "Empty lists and null bounds mean any.",
      code: curl(`${b}/thesis`),
    },
    {
      id: "put-thesis",
      request: "PUT /thesis",
      title: "Replace your thesis",
      description: "Send the whole thesis; it replaces the current one.",
      code: curl(`${b}/thesis`, { method: "PUT", json: EXAMPLE_BODIES.thesis }),
    },
    {
      id: "list-deals",
      request: "GET /deals",
      title: "List deals",
      description: "Filter by stage.",
      code: curl(`${b}/deals?stage=screening`),
    },
    {
      id: "create-deal",
      request: "POST /deals",
      title: "Add a deal",
      description: "Lands in the stage you choose, inbound by default.",
      code: curl(`${b}/deals`, { method: "POST", json: EXAMPLE_BODIES.deal }),
    },
    {
      id: "list-positions",
      request: "GET /positions",
      title: "List positions with their marks",
      description: "Filter by companyId or vehicleId.",
      code: curl(`${b}/positions`),
    },
    {
      id: "create-position",
      request: "POST /positions",
      title: "Add a position",
      description: "Use vehicle and company ids from your workspace.",
      code: curl(`${b}/positions`, { method: "POST", json: EXAMPLE_BODIES.position }),
    },
    {
      id: "create-mark",
      request: "POST /positions/{id}/marks",
      title: "Mark a position",
      description: "Marks are appended to the history, never overwritten.",
      code: curl(`${b}/positions/$POSITION_ID/marks`, { method: "POST", json: EXAMPLE_BODIES.mark }),
    },
    {
      id: "company-updates",
      request: "GET /companies/{id}/updates",
      title: "Read a company’s monthly updates",
      description: "Newest period first.",
      code: curl(`${b}/companies/$COMPANY_ID/updates`),
    },
    {
      id: "list-webhooks",
      request: "GET /webhooks",
      title: "List webhook endpoints",
      description: "Secrets are never listed.",
      code: curl(`${b}/webhooks`),
    },
    {
      id: "create-webhook",
      request: "POST /webhooks",
      title: "Add a webhook endpoint",
      description: "The response holds the signing secret. It is shown only once.",
      code: curl(`${b}/webhooks`, { method: "POST", json: EXAMPLE_BODIES.webhook }),
    },
    {
      id: "delete-webhook",
      request: "DELETE /webhooks/{id}",
      title: "Delete a webhook endpoint",
      description: "Stops deliveries straight away.",
      code: curl(`${b}/webhooks/$WEBHOOK_ID`, { method: "DELETE" }),
    },
  ];
}

export const ERROR_ENVELOPE_EXAMPLE = JSON.stringify(
  {
    error: {
      code: "validation_failed",
      message: "Some fields need changes.",
      details: [{ field: "founderEmail", message: "Use your email at example.com, so the investor can tell the application comes from the company." }],
    },
  },
  null,
  2,
);

export const LIST_RESPONSE_EXAMPLE = JSON.stringify({ data: ["…"], nextCursor: "YzE6M2YwYzJhNWUtOGIxZC00YzdhLTllMmYtNmQ0YjFhMGM5ZTEx" }, null, 2);

export const WEBHOOK_PAYLOAD_EXAMPLE = JSON.stringify(
  {
    id: "evt_5d1c3f9a8b7e4c2d9f0a1b2c3d4e5f60",
    type: "application.submitted",
    createdAt: "2026-12-01T09:30:04.112Z",
    livemode: true,
    data: { application: { id: "…", companyName: "Example Robotics", status: "new", fitScore: null } },
  },
  null,
  2,
);

/** Node.js receiver check, mirroring how deliveries are signed. Header names come from the signer. */
export const WEBHOOK_VERIFY_SNIPPET = `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody: the request body exactly as received, before any JSON parsing.
// header: the ${SIGNATURE_HEADER} header. secret: your endpoint's signing secret (whsec_…).
export function verifyRoundPathSignature(rawBody, header, secret, toleranceSeconds = ${SIGNATURE_TOLERANCE_SECONDS}) {
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t") timestamp = Number(value);
    if (key === "v1") signatures.push(value);
  }
  if (!Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(\`\${timestamp}.\${rawBody}\`).digest();
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

// Each delivery has its own ${DELIVERY_HEADER}: store it and skip repeats.
// ${EVENT_HEADER} names the event, the same as "type" in the body.`;
