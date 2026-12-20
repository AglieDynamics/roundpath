import type { BetaContentBlock, BetaTextCitation } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { describe, expect, it } from "vitest";
import type { CitedClaim } from "@/db/schema/evaluation";
import { citationLabel, isUnreadEntry, parseClaimsRegister, unreadFileClaims, type SourceDocument } from "./claims";

const DOCS: SourceDocument[] = [
  { fileId: "f-deck", fileName: "deck.pdf" },
  { fileId: "f-model", fileName: "model.csv" },
  {
    fileId: "f-xlsx",
    fileName: "model.xlsx",
    anchors: [
      { kind: "sheet", sheet: "P&L", row: null },
      { kind: "sheet", sheet: "P&L", row: 3 },
      { kind: "sheet", sheet: "P&L", row: 14 },
      { kind: "sheet", sheet: "P&L", row: 16 },
      { kind: "sheet", sheet: "Team", row: null },
      { kind: "sheet", sheet: "Team", row: 2 },
    ],
  },
  {
    fileId: "f-docx",
    fileName: "plan.docx",
    anchors: [
      { kind: "paragraph", paragraph: 1 },
      { kind: "paragraph", paragraph: 2 },
      { kind: "paragraph", paragraph: 3 },
    ],
  },
];

function text(value: string, citations: BetaTextCitation[] | null = null): BetaContentBlock {
  return { type: "text", text: value, citations };
}

function blocks(documentIndex: number, start: number, end: number, cited: string): BetaTextCitation {
  return {
    type: "content_block_location",
    cited_text: cited,
    document_index: documentIndex,
    document_title: DOCS[documentIndex]?.fileName ?? null,
    start_block_index: start,
    end_block_index: end,
    file_id: null,
  };
}

function page(documentIndex: number, pageNumber: number, cited: string): BetaTextCitation {
  return {
    type: "page_location",
    cited_text: cited,
    document_index: documentIndex,
    document_title: DOCS[documentIndex]?.fileName ?? null,
    start_page_number: pageNumber,
    end_page_number: pageNumber + 1,
    file_id: null,
  };
}

describe("claims register", () => {
  it("takes file and page from the API's citations, never from the text", () => {
    const claims = parseClaimsRegister(
      [
        text("D3 | "),
        text("The serviceable market is EUR 131m a year (slide 9).", [page(0, 5, "SAM scenario EUR 131m a year")]),
        text("\nD5 | "),
        text("The founders previously scaled a 40-person team.", [page(0, 10, "Scaled a team of 40")]),
        text("\n"),
      ],
      DOCS,
    );
    expect(claims).toEqual([
      {
        id: "C1",
        dimension: "D3",
        claim: "The serviceable market is EUR 131m a year (slide 9).",
        quote: "SAM scenario EUR 131m a year",
        fileId: "f-deck",
        fileName: "deck.pdf",
        page: 5,
        status: "sourced",
      },
      {
        id: "C2",
        dimension: "D5",
        claim: "The founders previously scaled a 40-person team.",
        quote: "Scaled a team of 40",
        fileId: "f-deck",
        fileName: "deck.pdf",
        page: 10,
        status: "sourced",
      },
    ]);
  });

  it("drops lines with no citation into the material", () => {
    const claims = parseClaimsRegister(
      [text("Here is the register.\nD1 | CAC is low.\nG | "), text("The round is EUR 1.5m.", [page(0, 13, "Ask: EUR 1.5m")])],
      DOCS,
    );
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ id: "C1", dimension: "general", claim: "The round is EUR 1.5m.", page: 13 });
  });

  it("ignores citations that point outside the documents sent", () => {
    const claims = parseClaimsRegister([text("D2 | Revenue grows.", [page(7, 2, "x")])], DOCS);
    expect(claims).toEqual([]);
  });

  it("keeps text citations without a page", () => {
    const claims = parseClaimsRegister(
      [
        text("D2 | "),
        text("Year 1 revenue is 985 thousand.", [
          { type: "char_location", cited_text: "Revenue,985", document_index: 1, document_title: "model.csv", start_char_index: 0, end_char_index: 11, file_id: null },
        ]),
      ],
      DOCS,
    );
    expect(claims[0]).toMatchObject({ fileName: "model.csv", page: null, quote: "Revenue,985" });
    expect(citationLabel(claims[0]!)).toBe("model.csv");
  });

  it("places Excel claims on the sheet and rows, and Word claims on the paragraphs, the API cited", () => {
    const claims = parseClaimsRegister(
      [
        text("D2 | "),
        text("Year 1 revenue is 985 thousand.", [blocks(2, 2, 3, "Row 14: Revenue | 985 | 1840")]),
        text("\nD2 | "),
        text("Opex grows from 700 to 1100.", [blocks(2, 2, 4, "Row 14: … Row 16: …")]),
        text("\nD5 | "),
        text("The model covers the team.", [blocks(2, 3, 6, "Row 16: … Sheet Team … Row 2: …")]),
        text("\nG | "),
        text("The model has a P&L sheet.", [blocks(2, 0, 1, "Sheet P&L: used range A1:C16")]),
        text("\nD7 | "),
        text("No customer is over 10% of revenue.", [blocks(3, 1, 2, "No customer is over 10% of revenue.")]),
        text("\nD8 | "),
        text("The licence was filed in 2025.", [blocks(3, 1, 3, "Licence filed. Approval due 2026.")]),
      ],
      DOCS,
    );
    expect(claims[0]).toEqual({
      id: "C1",
      dimension: "D2",
      claim: "Year 1 revenue is 985 thousand.",
      quote: "Row 14: Revenue | 985 | 1840",
      fileId: "f-xlsx",
      fileName: "model.xlsx",
      page: null,
      status: "sourced",
      location: { kind: "sheet", sheet: "P&L", rows: { first: 14, last: 14 } },
    });
    expect(claims.map(citationLabel)).toEqual([
      "model.xlsx, sheet P&L, row 14",
      "model.xlsx, sheet P&L, rows 14 to 16",
      // A citation that runs into the next sheet is placed on the sheet it starts in.
      "model.xlsx, sheet P&L, row 16",
      "model.xlsx, sheet P&L",
      "plan.docx, paragraph 2",
      "plan.docx, paragraphs 2 to 3",
    ]);
  });

  it("labels stored claims without a location, or with one that doesn't fit, by file and page alone", () => {
    const stored: CitedClaim = { id: "C1", dimension: "D2", claim: "x", quote: "y", fileId: "f", fileName: "model.csv", page: null, status: "sourced" };
    expect(citationLabel(stored)).toBe("model.csv");
    expect(citationLabel({ ...stored, location: { kind: "sheet", sheet: "", rows: null } })).toBe("model.csv");
    expect(citationLabel({ ...stored, location: { kind: "paragraphs", first: 0, last: 2 } })).toBe("model.csv");
    expect(citationLabel({ ...stored, fileName: "deck.pdf", page: 4, location: { kind: "paragraphs", first: 1, last: 1 } })).toBe("deck.pdf, page 4");
    expect(citationLabel({ ...stored, fileName: "plan.docx", location: { kind: "paragraphs", first: 1200, last: 1200 } })).toBe(
      "plan.docx, paragraph 1,200",
    );
  });

  it("keeps a block citation into a document sent without anchors, by file alone", () => {
    const claims = parseClaimsRegister([text("D2 | Revenue is 985.", [blocks(1, 0, 1, "Revenue,985")])], DOCS);
    expect(claims[0]).not.toHaveProperty("location");
    expect(citationLabel(claims[0]!)).toBe("model.csv");
  });

  it("records unread files as unverified register entries", () => {
    const entries = unreadFileClaims([{ fileId: "f-x", fileName: "model.xlsx", reason: "The file is password-protected." }]);
    expect(entries[0]).toEqual({
      id: "N1",
      dimension: "general",
      claim: "Not read: The file is password-protected.",
      quote: "",
      fileId: "f-x",
      fileName: "model.xlsx",
      page: null,
      status: "unverified",
    });
    expect(isUnreadEntry(entries[0]!)).toBe(true);
    expect(citationLabel({ fileName: "deck.pdf", page: 4 })).toBe("deck.pdf, page 4");
  });
});
