/**
 * The OpenAPI 3.1 document for /api/v1, generated from the Zod schemas the handlers validate
 * with (components and query parameters) plus the path table below. Pure.
 */
import { z } from "zod";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageQuerySchema } from "./pagination";
import { API_REQUESTS_PER_MINUTE } from "./rate-window";
import {
  apiRegistry,
  applicationListQuerySchema,
  dealListQuerySchema,
  positionListQuerySchema,
  webhookPayloadSchemas,
} from "./schemas";

type Json = Record<string, unknown>;

const ref = (id: string): Json => ({ $ref: `#/components/schemas/${id}` });
const jsonContent = (id: string): Json => ({ "application/json": { schema: ref(id) } });

/** The standard error responses for a route, by status code. */
function errors(...codes: number[]): Json {
  const description: Record<number, string> = {
    400: "Invalid request or query parameters",
    401: "Missing or invalid API key",
    403: "The key or plan doesn't allow this",
    404: "Not found in this workspace",
    409: "Conflict with the current state",
    413: "Body too large",
    415: "Unsupported content type",
    422: "Validation failed",
    429: "Rate limited; see Retry-After",
  };
  return Object.fromEntries(
    [401, 403, 429, ...codes].map((code) => [String(code), { description: description[code], content: jsonContent("Error") }]),
  );
}

/** Query parameters from a Zod object schema. */
function queryParameters(schema: z.ZodObject): Json[] {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" });
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    in: "query",
    required: false,
    ...(typeof property === "object" && typeof property.description === "string" ? { description: property.description } : {}),
    schema: property,
  }));
}

const idParameter = (what: string): Json => ({ name: "id", in: "path", required: true, description: `${what} id`, schema: { type: "string", format: "uuid" } });

function ok(status: number, description: string, schemaId?: string): Json {
  return { [String(status)]: schemaId ? { description, content: jsonContent(schemaId) } : { description } };
}

function components(): Json {
  const { schemas } = z.toJSONSchema(apiRegistry, {
    target: "draft-2020-12",
    io: "input",
    uri: (id) => `#/components/schemas/${id}`,
  });
  // Component schemas live inside the document, so the standalone $schema and $id keys go.
  return Object.fromEntries(
    Object.entries(schemas).map(([id, schema]) => [
      id,
      Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "$schema" && key !== "$id")),
    ]),
  );
}

const DESCRIPTION = [
  "REST over HTTPS with JSON bodies. Authenticate with `Authorization: Bearer <key>`.",
  "Read keys can call GET endpoints; write keys can call everything. Live keys act on your workspace; test keys act only on its sandbox.",
  `Each key may make ${API_REQUESTS_PER_MINUTE} requests a minute; responses carry X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Reset, and a 429 carries Retry-After.`,
  "Errors use one envelope: `{ \"error\": { \"code\", \"message\", \"details\": [{ \"field\", \"message\" }] } }`.",
  `Lists return \`{ data, nextCursor }\`; pass \`cursor=<nextCursor>\` for the next page and \`limit\` (1 to ${MAX_PAGE_SIZE}, default ${DEFAULT_PAGE_SIZE}).`,
  "Webhook deliveries are signed: `RoundPath-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of \"<t>.<raw body>\" with the endpoint secret>`. Reject timestamps older than five minutes and compare in constant time.",
].join("\n\n");

function paths(): Json {
  return {
    "/applications": {
      get: {
        operationId: "listApplications",
        summary: "List applications, newest first",
        parameters: queryParameters(applicationListQuerySchema),
        responses: { ...ok(200, "A page of applications", "ApplicationList"), ...errors(400) },
      },
      post: {
        operationId: "createApplication",
        summary: "Submit an application from your own form",
        description:
          "Send the deck as a multipart file part (`deck`, PDF up to 50 MB) with the fields as JSON in a `data` part, or send JSON with a `deckUrl` (https only, fetched once). Runs the same checks as the hosted form; problems the founder can fix come back as a 422 with one detail per field.",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["data", "deck"],
                properties: { data: ref("ApplicationCreateData"), deck: { type: "string", contentMediaType: "application/pdf" } },
              },
              encoding: { data: { contentType: "application/json" }, deck: { contentType: "application/pdf" } },
            },
            ...jsonContent("ApplicationCreate"),
          },
        },
        responses: { ...ok(201, "The application, accepted and queued for scoring", "Application"), ...errors(400, 413, 415, 422) },
      },
    },
    "/applications/{id}": {
      get: {
        operationId: "getApplication",
        summary: "One application with its validation, fit score, scorecard order state and human review",
        parameters: [idParameter("Application")],
        responses: { ...ok(200, "The application", "ApplicationDetail"), ...errors(404) },
      },
    },
    "/applications/{id}/status": {
      patch: {
        operationId: "updateApplicationStatus",
        summary: "Move an application to screening, diligence, passed or invested",
        description: "Screening creates the deal in your pipeline. Passing needs a reason. A founderMessage is emailed to the founder.",
        parameters: [idParameter("Application")],
        requestBody: { required: true, content: jsonContent("ApplicationStatusUpdate") },
        responses: { ...ok(200, "The updated application", "Application"), ...errors(404, 409, 415, 422) },
      },
    },
    "/applications/{id}/rescore": {
      post: {
        operationId: "rescoreApplication",
        summary: "Score an application again with a new scorecard",
        parameters: [idParameter("Application")],
        responses: { ...ok(202, "Scoring queued", "Application"), ...errors(404, 409) },
      },
    },
    "/thesis": {
      get: { operationId: "getThesis", summary: "Your investment thesis", responses: { ...ok(200, "The thesis", "Thesis") } },
      put: {
        operationId: "replaceThesis",
        summary: "Replace your investment thesis",
        requestBody: { required: true, content: jsonContent("ThesisUpdate") },
        responses: { ...ok(200, "The saved thesis", "Thesis"), ...errors(415, 422) },
      },
    },
    "/deals": {
      get: {
        operationId: "listDeals",
        summary: "List deals, newest first",
        parameters: queryParameters(dealListQuerySchema),
        responses: { ...ok(200, "A page of deals", "DealList"), ...errors(400) },
      },
      post: {
        operationId: "createDeal",
        summary: "Add a deal to your pipeline",
        requestBody: { required: true, content: jsonContent("DealCreate") },
        responses: { ...ok(201, "The deal", "Deal"), ...errors(415, 422) },
      },
    },
    "/positions": {
      get: {
        operationId: "listPositions",
        summary: "List positions with their mark history",
        parameters: queryParameters(positionListQuerySchema),
        responses: { ...ok(200, "A page of positions", "PositionList"), ...errors(400) },
      },
      post: {
        operationId: "createPosition",
        summary: "Record a position",
        requestBody: { required: true, content: jsonContent("PositionCreate") },
        responses: { ...ok(201, "The position", "Position"), ...errors(415, 422) },
      },
    },
    "/positions/{id}/marks": {
      post: {
        operationId: "createMark",
        summary: "Add a mark to a position",
        parameters: [idParameter("Position")],
        requestBody: { required: true, content: jsonContent("MarkCreate") },
        responses: { ...ok(201, "The mark", "Mark"), ...errors(404, 415, 422) },
      },
    },
    "/companies/{id}/updates": {
      get: {
        operationId: "listCompanyUpdates",
        summary: "A portfolio company's monthly updates, newest first",
        parameters: [idParameter("Portfolio company"), ...queryParameters(pageQuerySchema)],
        responses: { ...ok(200, "A page of updates", "CompanyUpdateList"), ...errors(400, 404) },
      },
    },
    "/webhooks": {
      get: {
        operationId: "listWebhooks",
        summary: "List webhook endpoints",
        responses: { ...ok(200, "Every endpoint", "WebhookEndpointList") },
      },
      post: {
        operationId: "createWebhook",
        summary: "Add a webhook endpoint",
        description: "The URL must be https and resolve to public addresses. The signing secret is returned only in this response.",
        requestBody: { required: true, content: jsonContent("WebhookCreate") },
        responses: { ...ok(201, "The endpoint with its signing secret", "WebhookEndpointCreated"), ...errors(415, 422) },
      },
    },
    "/webhooks/{id}": {
      delete: {
        operationId: "deleteWebhook",
        summary: "Delete a webhook endpoint",
        parameters: [idParameter("Webhook endpoint")],
        responses: { ...ok(204, "Deleted"), ...errors(404) },
      },
    },
  };
}

function webhooks(): Json {
  const schemaIds = Object.fromEntries(
    Object.entries(webhookPayloadSchemas).map(([event, schema]) => [event, apiRegistry.get(schema)?.id ?? event]),
  );
  return Object.fromEntries(
    Object.entries(schemaIds).map(([event, id]) => [
      event,
      {
        post: {
          summary: `Sent for ${event}`,
          parameters: [
            { name: "RoundPath-Signature", in: "header", required: true, schema: { type: "string" } },
            { name: "RoundPath-Event", in: "header", required: true, schema: { type: "string", const: event } },
            { name: "RoundPath-Delivery", in: "header", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: { required: true, content: jsonContent(id) },
          responses: { "2XX": { description: "Received. Anything else is retried with backoff for 24 hours." } },
        },
      },
    ]),
  );
}

export function buildOpenApiDocument(): Json {
  return {
    openapi: "3.1.0",
    info: { title: "RoundPath API", version: "1.0.0", description: DESCRIPTION },
    servers: [{ url: "/api/v1", description: "This RoundPath instance" }],
    security: [{ bearerAuth: [] }],
    paths: paths(),
    webhooks: webhooks(),
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: "rp_live_… or rp_test_… key" } },
      schemas: components(),
    },
  };
}
