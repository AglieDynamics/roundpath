import { describe, expect, it } from "vitest";
import { decodeEncodedWords, headerValue, NO_SUBJECT, SUMMARY_MAX_LENGTH, subjectSummary } from "./headers";

describe("headerValue", () => {
  it("finds a header regardless of case", () => {
    const headers = [
      { name: "from", value: "a@fund.vc" },
      { name: "Subject", value: "Hello" },
    ];
    expect(headerValue(headers, "From")).toBe("a@fund.vc");
    expect(headerValue(headers, "SUBJECT")).toBe("Hello");
    expect(headerValue(headers, "Cc")).toBeNull();
  });
});

describe("decodeEncodedWords", () => {
  it("decodes base64 and quoted-printable words", () => {
    expect(decodeEncodedWords("=?UTF-8?B?U8OpcmllIEEgcm91bmQ=?=")).toBe("Série A round");
    expect(decodeEncodedWords("=?ISO-8859-1?Q?Caf=E9_meeting?=")).toBe("Café meeting");
  });

  it("joins adjacent encoded words and keeps plain text around them", () => {
    expect(decodeEncodedWords("Re: =?UTF-8?Q?Acme_?= =?UTF-8?Q?seed?= deck")).toBe("Re: Acme seed deck");
  });

  it("leaves words in an unknown charset as they are", () => {
    expect(decodeEncodedWords("=?X-UNKNOWN?Q?abc?=")).toBe("=?X-UNKNOWN?Q?abc?=");
  });
});

describe("subjectSummary", () => {
  it("puts a folded subject on one trimmed line", () => {
    expect(subjectSummary("  Re: Acme\r\n   seed round  ")).toBe("Re: Acme seed round");
  });

  it("names a missing subject", () => {
    expect(subjectSummary("   ")).toBe(NO_SUBJECT);
    expect(subjectSummary(null)).toBe(NO_SUBJECT);
  });

  it("caps long subjects with an ellipsis", () => {
    const summary = subjectSummary("x".repeat(500));
    expect(summary).toHaveLength(SUMMARY_MAX_LENGTH);
    expect(summary.endsWith("…")).toBe(true);
  });
});
