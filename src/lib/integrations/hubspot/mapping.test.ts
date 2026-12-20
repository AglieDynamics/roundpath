import { describe, expect, it } from "vitest";
import {
  accountInfoFrom,
  initialMapping,
  mappingProblems,
  readAccountInfo,
  readSyncSettings,
  suggestStageMapping,
  toDealPipelines,
  withAccountInfo,
  withSyncSettings,
  type DealPipeline,
  type StageMapping,
} from "./mapping";
import { pipelinesResponseSchema } from "./schemas";

/** GET /crm/pipelines/2026-09/deals for a new HubSpot account: the default "Sales Pipeline". */
const defaultPipelines = pipelinesResponseSchema.parse({
  results: [
    {
      id: "default",
      label: "Sales Pipeline",
      displayOrder: 0,
      archived: false,
      createdAt: "2026-01-05T10:00:00Z",
      updatedAt: "2026-01-05T10:00:00Z",
      stages: [
        { id: "closedlost", label: "Closed lost", displayOrder: 6, archived: false, metadata: { isClosed: "true", probability: "0.0" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "appointmentscheduled", label: "Appointment scheduled", displayOrder: 0, archived: false, metadata: { isClosed: "false", probability: "0.2" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "qualifiedtobuy", label: "Qualified to buy", displayOrder: 1, archived: false, metadata: { isClosed: "false", probability: "0.4" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "presentationscheduled", label: "Presentation scheduled", displayOrder: 2, archived: false, metadata: { isClosed: "false", probability: "0.6" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "decisionmakerboughtin", label: "Decision maker bought-in", displayOrder: 3, archived: false, metadata: { isClosed: "false", probability: "0.8" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "contractsent", label: "Contract sent", displayOrder: 4, archived: false, metadata: { isClosed: "false", probability: "0.9" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "closedwon", label: "Closed won", displayOrder: 5, archived: false, metadata: { isClosed: "true", probability: "1.0" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
        { id: "old", label: "Old stage", displayOrder: 7, archived: true, metadata: { isClosed: "false" }, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", writePermissions: "CRM_PERMISSIONS_ENFORCEMENT" },
      ],
    },
    { id: "archived", label: "Retired", displayOrder: 1, archived: true, createdAt: "2026-01-05T10:00:00Z", updatedAt: "2026-01-05T10:00:00Z", stages: [] },
  ],
});

const [salesPipeline] = toDealPipelines(defaultPipelines) as [DealPipeline];

const fullMapping: StageMapping = {
  inbound: "appointmentscheduled",
  screening: "qualifiedtobuy",
  diligence: "presentationscheduled",
  ic: "decisionmakerboughtin",
  term_sheet: "contractsent",
  closed: "closedwon",
  passed: "closedlost",
};

describe("HubSpot pipelines", () => {
  it("drops archived pipelines and stages and sorts stages by display order", () => {
    expect(toDealPipelines(defaultPipelines)).toHaveLength(1);
    expect(salesPipeline.stages.map((s) => s.id)).toEqual([
      "appointmentscheduled",
      "qualifiedtobuy",
      "presentationscheduled",
      "decisionmakerboughtin",
      "contractsent",
      "closedwon",
      "closedlost",
    ]);
    expect(salesPipeline.stages[5]).toEqual({ id: "closedwon", label: "Closed won", isClosed: true, probability: 1 });
  });
});

describe("stage mapping suggestions", () => {
  it("maps HubSpot's default pipeline in order, won to Closed and lost to Passed", () => {
    expect(suggestStageMapping(salesPipeline)).toEqual(fullMapping);
  });

  it("prefers stages named like RoundPath's", () => {
    const pipeline: DealPipeline = {
      id: "vc",
      label: "Deal flow",
      stages: [
        { id: "a", label: "Sourced", isClosed: false, probability: 0.1 },
        { id: "b", label: "Due diligence", isClosed: false, probability: 0.3 },
        { id: "c", label: "Investment committee", isClosed: false, probability: 0.5 },
        { id: "d", label: "Term sheet", isClosed: false, probability: 0.7 },
        { id: "e", label: "Screening", isClosed: false, probability: 0.2 },
        { id: "f", label: "Invested", isClosed: true, probability: 1 },
        { id: "g", label: "Passed", isClosed: true, probability: 0 },
      ],
    };
    expect(suggestStageMapping(pipeline)).toEqual({
      inbound: "a",
      screening: "e",
      diligence: "b",
      ic: "c",
      term_sheet: "d",
      closed: "f",
      passed: "g",
    });
  });

  it("reuses the last open stage when the pipeline has fewer stages than RoundPath", () => {
    const pipeline: DealPipeline = {
      id: "short",
      label: "Short",
      stages: [
        { id: "open1", label: "Talking", isClosed: false, probability: 0.2 },
        { id: "open2", label: "Deciding", isClosed: false, probability: 0.6 },
        { id: "won", label: "Done", isClosed: true, probability: 1 },
      ],
    };
    expect(suggestStageMapping(pipeline)).toEqual({
      inbound: "open1",
      screening: "open2",
      diligence: "open2",
      ic: "open2",
      term_sheet: "open2",
      closed: "won",
      passed: "won",
    });
  });

  it("has no suggestion for a pipeline without stages", () => {
    expect(suggestStageMapping({ id: "empty", label: "Empty", stages: [] })).toBeNull();
  });

  it("keeps a saved mapping that still fits and replaces one whose stage was removed", () => {
    expect(initialMapping(salesPipeline, { pipelineId: "default", stages: { ...fullMapping, ic: "contractsent" } })).toEqual({
      mapping: { ...fullMapping, ic: "contractsent" },
      replaced: false,
    });
    expect(initialMapping(salesPipeline, { pipelineId: "default", stages: { ...fullMapping, ic: "deleted" } })).toEqual({
      mapping: fullMapping,
      replaced: true,
    });
    expect(initialMapping(salesPipeline, { pipelineId: "other", stages: fullMapping })).toEqual({ mapping: fullMapping, replaced: false });
  });

  it("lists RoundPath stages mapped to missing stages", () => {
    expect(mappingProblems(salesPipeline, fullMapping)).toEqual([]);
    expect(mappingProblems(salesPipeline, { ...fullMapping, diligence: "nope", passed: undefined })).toEqual(["diligence", "passed"]);
  });
});

describe("sync cursor", () => {
  it("round-trips the settings and keeps other keys", () => {
    const cursor = withSyncSettings({ uiDomain: "app-eu1.hubspot.com" }, { pipelineId: "default", stages: fullMapping });
    expect(cursor["stage:term_sheet"]).toBe("contractsent");
    expect(cursor.uiDomain).toBe("app-eu1.hubspot.com");
    expect(readSyncSettings(cursor)).toEqual({ pipelineId: "default", stages: fullMapping });
  });

  it("reads no settings until every stage is mapped", () => {
    expect(readSyncSettings(null)).toBeNull();
    const cursor = withSyncSettings(null, { pipelineId: "default", stages: fullMapping });
    delete cursor["stage:passed"];
    expect(readSyncSettings(cursor)).toBeNull();
  });

  it("stores the account's UI host and currencies", () => {
    const info = accountInfoFrom({
      portalId: 1234567,
      uiDomain: "app-eu1.hubspot.com",
      companyCurrency: "EUR",
      additionalCurrencies: ["usd", "EUR", "GBP"],
      portalName: "Northwind Ventures",
    });
    expect(info).toEqual({ uiDomain: "app-eu1.hubspot.com", currencies: ["EUR", "USD", "GBP"] });
    expect(readAccountInfo(withAccountInfo({ pipeline: "default" }, info))).toEqual(info);
    expect(readAccountInfo(null)).toEqual({ uiDomain: null, currencies: [] });
  });
});
