import { describe, expect, it } from "vitest";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/events";
import { buildOpenApiDocument } from "./openapi";

const doc = buildOpenApiDocument();
const schemas = (doc.components as { schemas: Record<string, unknown> }).schemas;

function refs(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => refs(v, found));
  else if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (key === "$ref" && typeof v === "string") found.push(v);
      else refs(v, found);
    }
  }
  return found;
}

describe("OpenAPI document", () => {
  it("is OpenAPI 3.1 with bearer auth", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.security).toEqual([{ bearerAuth: [] }]);
  });

  it("resolves every $ref to a component", () => {
    const missing = refs(doc).filter((r) => !(r.replace("#/components/schemas/", "") in schemas));
    expect(missing).toEqual([]);
  });

  it("documents every endpoint and webhook event", () => {
    expect(Object.keys(doc.paths as object).sort()).toEqual(
      [
        "/applications",
        "/applications/{id}",
        "/applications/{id}/rescore",
        "/applications/{id}/status",
        "/companies/{id}/updates",
        "/deals",
        "/positions",
        "/positions/{id}/marks",
        "/thesis",
        "/webhooks",
        "/webhooks/{id}",
      ].sort(),
    );
    expect(Object.keys(doc.webhooks as object).sort()).toEqual([...WEBHOOK_EVENTS].sort());
  });

  it("generates list filters from the query schemas", () => {
    const get = (doc.paths as Record<string, { get: { parameters: { name: string }[] } }>)["/applications"]!.get;
    expect(get.parameters.map((p) => p.name)).toEqual(
      expect.arrayContaining(["limit", "cursor", "status", "scoreMin", "scoreMax", "stage", "sector", "submittedAfter", "submittedBefore"]),
    );
  });

  it("documents the paid human review on application.scored and on one application", () => {
    type ObjectSchema = { properties: Record<string, unknown>; required: string[] };
    const scored = schemas.ApplicationScoredEvent as { properties: { data: ObjectSchema } };
    expect(scored.properties.data.required).toEqual(["application", "review"]);
    expect(scored.properties.data.properties.review).toMatchObject({ anyOf: [{ $ref: "#/components/schemas/ApplicationReview" }, { type: "null" }] });
    const getOne = (doc.paths as Record<string, { get: { responses: Record<string, { content: Record<string, { schema: unknown }> }> } }>)[
      "/applications/{id}"
    ]!.get;
    expect(getOne.responses["200"]!.content["application/json"]!.schema).toEqual({ $ref: "#/components/schemas/ApplicationDetail" });
    expect((schemas.ApplicationDetail as ObjectSchema).required).toContain("review");
  });

  it("keeps component schemas free of standalone $schema and $id", () => {
    for (const schema of Object.values(schemas)) {
      expect(schema).not.toHaveProperty("$schema");
      expect(schema).not.toHaveProperty("$id");
    }
  });
});
