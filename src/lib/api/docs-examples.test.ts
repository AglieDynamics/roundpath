import { createHmac, timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signatureHeader } from "@/lib/webhooks/signing";
import { EXAMPLE_BODIES, WEBHOOK_VERIFY_SNIPPET, apiExamples } from "./docs-examples";
import {
  applicationCreateJsonSchema,
  applicationCreateMultipartDataSchema,
  applicationStatusUpdateSchema,
  dealCreateSchema,
  markCreateSchema,
  positionCreateSchema,
  thesisInputSchema,
  webhookCreateSchema,
} from "./schemas";

describe("documented request bodies", () => {
  it("are accepted by the API's own schemas", () => {
    expect(applicationCreateJsonSchema.safeParse(EXAMPLE_BODIES.applicationJson).success).toBe(true);
    expect(applicationCreateMultipartDataSchema.safeParse(EXAMPLE_BODIES.applicationMultipartData).success).toBe(true);
    expect(applicationStatusUpdateSchema.safeParse(EXAMPLE_BODIES.statusUpdate).success).toBe(true);
    expect(thesisInputSchema.safeParse(EXAMPLE_BODIES.thesis).success).toBe(true);
    expect(dealCreateSchema.safeParse(EXAMPLE_BODIES.deal).success).toBe(true);
    expect(positionCreateSchema.safeParse(EXAMPLE_BODIES.position).success).toBe(true);
    expect(markCreateSchema.safeParse(EXAMPLE_BODIES.mark).success).toBe(true);
    expect(webhookCreateSchema.safeParse(EXAMPLE_BODIES.webhook).success).toBe(true);
  });

  it("contain no single quotes, so they survive the shell quoting", () => {
    expect(JSON.stringify(EXAMPLE_BODIES)).not.toContain("'");
  });
});

describe("apiExamples", () => {
  const examples = apiExamples("https://roundpath.test/api/v1/");

  it("targets the base URL and sends the key on every call", () => {
    for (const example of examples) {
      expect(example.code, example.id).toContain('"https://roundpath.test/api/v1/');
      expect(example.code, example.id).toContain('-H "Authorization: Bearer $ROUNDPATH_API_KEY"');
    }
  });

  it("has unique ids", () => {
    expect(new Set(examples.map((e) => e.id)).size).toBe(examples.length);
  });

  it("uploads the deck as a multipart part", () => {
    const upload = examples.find((e) => e.id === "create-application-file");
    expect(upload?.code).toContain("-F 'deck=@deck.pdf;type=application/pdf'");
    expect(upload?.code).toContain(";type=application/json'");
  });
});

describe("WEBHOOK_VERIFY_SNIPPET", () => {
  // Runs the documented snippet itself, so the docs can't describe a check that doesn't work.
  const body = WEBHOOK_VERIFY_SNIPPET.replace(/^import .*$/m, "").replace("export function", "function");
  const verify = new Function("createHmac", "timingSafeEqual", `${body}\nreturn verifyRoundPathSignature;`)(
    createHmac,
    timingSafeEqual,
  ) as (rawBody: string, header: string, secret: string) => boolean;

  it("accepts a delivery signed the way deliveries are signed", () => {
    const raw = JSON.stringify({ id: "evt_1", type: "application.submitted" });
    const header = signatureHeader("whsec_docs", Math.floor(Date.now() / 1000), raw);
    expect(verify(raw, header, "whsec_docs")).toBe(true);
  });

  it("refuses a changed body and an old timestamp", () => {
    const raw = JSON.stringify({ id: "evt_1" });
    const now = Math.floor(Date.now() / 1000);
    expect(verify(`${raw} `, signatureHeader("whsec_docs", now, raw), "whsec_docs")).toBe(false);
    expect(verify(raw, signatureHeader("whsec_docs", now - 3600, raw), "whsec_docs")).toBe(false);
  });
});
