import { describe, expect, it } from "vitest";
import { csvField, shortlistCsv, toShortlistStatus, type ShortlistExportRow } from "./shortlist-model";
import { displayHost, initials, stageLabels, typeAndLocation } from "./types";

const row: ShortlistExportRow = {
  id: "ORG-00008",
  name: ".406 Ventures",
  type: "VC Fund",
  location: "Boston, United States",
  stageCodes: "SA",
  sectors: ["AI", "Fintech"],
  chequeText: "$2M - $5M",
  fundSizeText: "$175M",
  fundYear: 2012,
  website: "https://www.406ventures.com",
  linkedinUrl: null,
  status: "meeting",
  note: 'Intro via "Sam", call Tuesday',
};

describe("csvField", () => {
  it("quotes and escapes quotes", () => {
    expect(csvField('a "b", c')).toBe('"a ""b"", c"');
    expect(csvField(null)).toBe('""');
    expect(csvField(42)).toBe('"42"');
  });

  it("neutralises values a spreadsheet would run as formulas", () => {
    expect(csvField("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvField("+1")).toBe(`"'+1"`);
    expect(csvField("-x")).toBe(`"'-x"`);
    expect(csvField("@me")).toBe(`"'@me"`);
  });
});

describe("shortlistCsv", () => {
  it("writes a header and one CRLF line per investor", () => {
    const csv = shortlistCsv([row]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe('"ID","Name","Type","Location","Stages","Sectors","Cheque","Latest fund","Website","LinkedIn","Status","Notes"');
    expect(lines[1]).toBe(
      '"ORG-00008",".406 Ventures","VC Fund","Boston, United States","Seed; Series A","AI; Fintech","$2M - $5M","$175M (2012)","https://www.406ventures.com","","Meeting","Intro via ""Sam"", call Tuesday"',
    );
    expect(lines[2]).toBe("");
  });

  it("writes only the header for an empty shortlist", () => {
    expect(shortlistCsv([]).split("\r\n")).toHaveLength(2);
  });
});

describe("toShortlistStatus", () => {
  it("keeps known statuses and reads anything else as to contact", () => {
    expect(toShortlistStatus("passed")).toBe("passed");
    expect(toShortlistStatus("archived")).toBe("to_contact");
  });
});

describe("display helpers", () => {
  it("labels stage codes", () => {
    expect(stageLabels("PSE")).toEqual(["Pre-seed", "Seed", "Early stage"]);
    expect(stageLabels(null)).toEqual([]);
  });

  it("joins type and location", () => {
    expect(typeAndLocation({ type: "VC Fund", location: null })).toBe("VC Fund");
    expect(typeAndLocation({ type: "VC Fund", location: "Paris, France" })).toBe("VC Fund · Paris, France");
  });

  it("makes initials", () => {
    expect(initials("Point Nine Capital")).toBe("PN");
    expect(initials(".406 Ventures")).toBe("4V");
    expect(initials("!!!")).toBe("?");
  });

  it("shows a bare host name", () => {
    expect(displayHost("https://www.point9.com/team")).toBe("point9.com");
  });
});
