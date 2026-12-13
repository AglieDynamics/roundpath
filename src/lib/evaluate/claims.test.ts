import type { BetaContentBlock, BetaTextCitation } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { describe, expect, it } from "vitest";
import { citationLabel, isUnreadEntry, parseClaimsRegister, unreadFileClaims, type SourceDocument } from "./claims";

const DOCS: SourceDocument[] = [
  { fileId: "f-deck", fileName: "deck.pdf" },
  { fileId: "f-model", fileName: "model.csv" },
];

function text(value: string, citations: BetaTextCitation[] | null = null): BetaContentBlock {
  return { type: "text", text: value, citations };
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

  it("records unread files as unverified register entries", () => {
    const entries = unreadFileClaims([{ fileId: "f-x", fileName: "model.xlsx", reason: "Excel files can't be read yet." }]);
    expect(entries[0]).toEqual({
      id: "N1",
      dimension: "general",
      claim: "Not read: Excel files can't be read yet.",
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
