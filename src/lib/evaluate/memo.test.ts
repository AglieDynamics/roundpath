import { describe, expect, it } from "vitest";
import { unreadFileClaims, type RegisterClaim } from "./claims";
import { evaluateRound } from "./engine";
import { composeMemo, type MemoInput } from "./memo";
import { EX, EX_INPUTS } from "./test-fixtures";

const CLAIMS: RegisterClaim[] = [
  {
    id: "C1",
    dimension: "D2",
    claim: "Year 1 revenue is 985 thousand EUR.",
    quote: "Row 14: Revenue | 985 | 1840",
    fileId: "f-xlsx",
    fileName: "model.xlsx",
    page: null,
    status: "sourced",
    location: { kind: "sheet", sheet: "P&L", rows: { first: 14, last: 14 } },
  },
  {
    id: "C2",
    dimension: "D8",
    claim: "The payment licence was filed in 2025.",
    quote: "We filed for the licence in 2025.",
    fileId: "f-docx",
    fileName: "plan.docx",
    page: null,
    status: "sourced",
    location: { kind: "paragraphs", first: 12, last: 12 },
  },
  ...unreadFileClaims([
    { fileId: "f-xlsx", fileName: "model.xlsx", reason: "Rows 501 to 600 of sheet Data, over the reader’s limit of 500 rows a sheet." },
    { fileId: "f-old", fileName: "cap-table.xlsx", reason: "The file is password-protected. Remove the password and upload it again." },
  ]),
];

function memo(overrides: Partial<MemoInput> = {}) {
  return composeMemo({
    tier: "pro",
    company: EX_INPUTS.company,
    currency: EX_INPUTS.currency,
    result: evaluateRound(EX_INPUTS, EX),
    claims: CLAIMS,
    redFlags: [{ text: "The licence is filed, not granted.", claimIds: ["C2"] }],
    claimsToVerify: [{ claimId: "C1", reason: "Plan figures are unaudited." }],
    questions: [],
    unstable: [],
    inputsOrigin: "founder",
    overridesApplied: 0,
    ...overrides,
  });
}

describe("memo", () => {
  it("cites Excel claims by sheet and row and Word claims by paragraph", () => {
    const sections = new Map(memo().sections.map((s) => [s.heading, s.lines]));
    expect(sections.get("Red flags")).toEqual(["The licence is filed, not granted. (plan.docx, paragraph 12)"]);
    expect(sections.get("Claims to verify")).toEqual(["Year 1 revenue is 985 thousand EUR. (model.xlsx, sheet P&L, row 14): Plan figures are unaudited."]);
  });

  it("lists files and parts of files that weren't read, in every tier", () => {
    const expected = [
      "model.xlsx: Rows 501 to 600 of sheet Data, over the reader’s limit of 500 rows a sheet.",
      "cap-table.xlsx: The file is password-protected. Remove the password and upload it again.",
    ];
    expect(memo().sections.find((s) => s.heading === "Material not read")?.lines).toEqual(expected);
    expect(memo({ tier: "snapshot" }).sections.find((s) => s.heading === "Material not read")?.lines).toEqual(expected);
  });
});
