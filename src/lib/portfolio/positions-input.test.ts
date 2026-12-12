import { describe, expect, it } from "vitest";
import { cashFlowInputSchema, fxFields, markInputSchema, positionInputSchema, vehicleInputSchema } from "./positions-input";
import { updateInputSchema } from "./updates-input";

const TODAY = "2026-12-12";
const VEHICLE = "0b6f3a8e-2d4c-4f6a-9b1e-7c5d3e2f1a0b";
const COMPANY = "5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d";

const position = {
  vehicleId: VEHICLE,
  companyId: COMPANY,
  instrument: "safe",
  currency: "USD",
  investedOn: "2025-03-01",
  cost: "250k",
  fxRate: "0.92",
  fxDate: "2025-03-01",
  ownershipPct: "",
  shares: "",
  valuationCap: "8m",
  discountPct: "20%",
  interestPct: "",
  maturityOn: "",
  notes: "",
};

describe("positionInputSchema", () => {
  it("parses typed amounts, percentages and empty optionals", () => {
    const parsed = positionInputSchema(TODAY).parse(position);
    expect(parsed).toMatchObject({
      cost: 250_000,
      fxRate: 0.92,
      valuationCap: 8_000_000,
      discountPct: 20,
      ownershipPct: null,
      shares: null,
      maturityOn: null,
      notes: null,
    });
  });

  it("rejects future dates, zero cost and unreadable numbers", () => {
    const result = positionInputSchema(TODAY).safeParse({ ...position, investedOn: "2027-01-01", cost: "0", fxRate: "abc" });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["investedOn", "cost", "fxRate"]));
  });

  it("caps percentages", () => {
    expect(positionInputSchema(TODAY).safeParse({ ...position, ownershipPct: "120" }).success).toBe(false);
    expect(positionInputSchema(TODAY).safeParse({ ...position, discountPct: "100" }).success).toBe(false);
  });
});

describe("other holdings schemas", () => {
  it("parses a vehicle with optional terms", () => {
    expect(
      vehicleInputSchema.parse({
        name: " Fund I ",
        kind: "fund",
        currency: "EUR",
        vintage: "2026",
        targetSize: "",
        managementFeePct: "2",
        carryPct: "20",
        hurdlePct: "",
      }),
    ).toEqual({
      name: "Fund I",
      kind: "fund",
      currency: "EUR",
      vintage: 2026,
      targetSize: null,
      managementFeePct: 2,
      carryPct: 20,
      hurdlePct: null,
    });
    expect(
      vehicleInputSchema.safeParse({
        name: "F",
        kind: "fund",
        currency: "EUR",
        vintage: "26.5",
        targetSize: "",
        managementFeePct: "",
        carryPct: "",
        hurdlePct: "",
      }).success,
    ).toBe(false);
  });

  it("refuses the exited method on a manual mark", () => {
    const mark = {
      positionId: VEHICLE,
      markedOn: "2026-06-30",
      value: "1.2m",
      method: "exited",
      fxRate: "",
      fxDate: "",
      note: "",
    };
    expect(markInputSchema(TODAY).safeParse(mark).success).toBe(false);
    expect(markInputSchema(TODAY).parse({ ...mark, method: "last_priced_round" }).value).toBe(1_200_000);
  });

  it("only takes vehicle-level ledger kinds", () => {
    const flow = { vehicleId: VEHICLE, kind: "management_fee", flowDate: "2026-01-01", amount: "50k", positionId: "", note: "" };
    expect(cashFlowInputSchema(TODAY).parse(flow)).toMatchObject({ amount: 50_000, positionId: null });
    expect(cashFlowInputSchema(TODAY).safeParse({ ...flow, kind: "capital_call" }).success).toBe(false);
  });

  it("requires FX across currencies only", () => {
    expect(fxFields(false, { fxRate: null, fxDate: null })).toEqual({ ok: true, fxRate: 1, fxDate: null });
    expect(fxFields(true, { fxRate: 1.1, fxDate: "2026-01-01" })).toEqual({ ok: true, fxRate: 1.1, fxDate: "2026-01-01" });
    const missing = fxFields(true, { fxRate: null, fxDate: null });
    expect(missing.ok).toBe(false);
    expect(!missing.ok && Object.keys(missing.fieldErrors)).toEqual(["fxRate", "fxDate"]);
  });
});

describe("updateInputSchema", () => {
  const update = {
    period: "2026-11",
    currency: "EUR",
    mrr: "42,500",
    burn: "80k",
    cash: "1.2m",
    runwayMonths: "",
    headcount: "14",
    highlights: "Signed two pilots",
    asks: "",
    email: " Founder@Acme.io ",
  };

  it("parses the founder's figures", () => {
    expect(updateInputSchema(TODAY).parse(update)).toEqual({
      period: "2026-11",
      currency: "EUR",
      mrr: 42_500,
      burn: 80_000,
      cash: 1_200_000,
      runwayMonths: null,
      headcount: 14,
      highlights: "Signed two pilots",
      asks: null,
      email: "founder@acme.io",
    });
  });

  it("only takes months from this one back two years", () => {
    expect(updateInputSchema(TODAY).safeParse({ ...update, period: "2027-01" }).success).toBe(false);
    expect(updateInputSchema(TODAY).safeParse({ ...update, period: "2024-11" }).success).toBe(false);
    expect(updateInputSchema(TODAY).safeParse({ ...update, period: "2026-12" }).success).toBe(true);
  });

  it("needs a whole headcount and a real email", () => {
    expect(updateInputSchema(TODAY).safeParse({ ...update, headcount: "3.5" }).success).toBe(false);
    expect(updateInputSchema(TODAY).safeParse({ ...update, email: "nope" }).success).toBe(false);
  });
});
