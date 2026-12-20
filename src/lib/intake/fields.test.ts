import { describe, expect, it } from "vitest";
import {
  applicationFieldsSchema,
  canonicalCountry,
  checkAnswers,
  consentProblem,
  consentFields,
  domainsMatch,
  emailDomain,
  readWebsite,
  sameFieldSet,
} from "./fields";

describe("readWebsite", () => {
  it("reads bare domains and full URLs to an origin and bare domain", () => {
    expect(readWebsite("acme.com")).toEqual({ website: "https://acme.com", domain: "acme.com" });
    expect(readWebsite("https://www.Acme.com/about?x=1")).toEqual({ website: "https://www.acme.com", domain: "acme.com" });
    expect(readWebsite("http://app.acme.io")).toEqual({ website: "http://app.acme.io", domain: "app.acme.io" });
  });

  it("refuses hosts that aren't public names", () => {
    for (const bad of ["", "localhost", "10.0.0.1", "http://[::1]", "ftp://acme.com", "acme .com", "https://a:b@acme.com", "acme.com:8080", "-acme.com"]) {
      expect(readWebsite(bad), bad).toBeNull();
    }
  });
});

describe("email domains", () => {
  it("takes the part after the last @", () => {
    expect(emailDomain("Ana@Acme.COM")).toBe("acme.com");
  });

  it("matches the company domain, its subdomains and its parent", () => {
    expect(domainsMatch("acme.com", "acme.com")).toBe(true);
    expect(domainsMatch("acme.com", "eu.acme.com")).toBe(true);
    expect(domainsMatch("app.acme.com", "acme.com")).toBe(true);
    expect(domainsMatch("acme.com", "notacme.com")).toBe(false);
    expect(domainsMatch("acme.com", "gmail.com")).toBe(false);
  });
});

describe("consent", () => {
  const questions = [{ id: "traction", label: "Traction so far", required: true }];

  it("lists the base fields and every question", () => {
    const keys = consentFields(questions).map((f) => f.key);
    expect(keys).toContain("deck");
    expect(keys).toContain("founderEmail");
    expect(keys.at(-1)).toBe("answers.traction");
  });

  it("compares field lists as sets", () => {
    expect(sameFieldSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameFieldSet(["a", "b"], ["a"])).toBe(false);
    expect(sameFieldSet(["a", "a"], ["a", "b"])).toBe(false);
  });
});

describe("checkAnswers", () => {
  const questions = [
    { id: "traction", label: "Traction", required: true },
    { id: "team", label: "Team", required: false },
  ];

  it("keeps answered questions and flags missing required ones", () => {
    expect(checkAnswers(questions, { team: "  Two founders " })).toEqual({
      answers: { team: "Two founders" },
      fieldErrors: { "answers.traction": "Answer this question" },
    });
  });

  it("refuses answers to questions the form doesn't ask", () => {
    expect(checkAnswers(questions, { traction: "€20K MRR", other: "x" }).fieldErrors).toEqual({
      "answers.other": "This form doesn’t ask that question",
    });
  });
});

describe("applicationFieldsSchema", () => {
  const valid = {
    companyName: "Acme",
    website: "acme.com",
    founderName: "Ana",
    founderEmail: "ANA@acme.com",
    stage: "seed",
    sectors: ["AI"],
    country: "Germany",
    roundSize: 1_500_000,
    currency: "EUR",
    oneLiner: "Robots that sort parcels.",
  };

  it("parses a complete application", () => {
    const parsed = applicationFieldsSchema.parse(valid);
    expect(parsed.founderEmail).toBe("ana@acme.com");
    expect(parsed.answers).toEqual({});
  });

  it("explains each problem in plain words", () => {
    const result = applicationFieldsSchema.safeParse({ ...valid, website: "localhost", sectors: [], roundSize: 0 });
    expect(result.success).toBe(false);
    const messages = result.error?.issues.map((i) => i.message) ?? [];
    expect(messages).toContain("Enter the company website, like acme.com");
    expect(messages).toContain("Choose at least one sector");
    expect(messages).toContain("Enter the round size, like 1.5m");
  });
});

describe("canonicalCountry", () => {
  it("uses the directory spelling when the name matches", () => {
    expect(canonicalCountry(" germany ", ["Germany", "France"])).toBe("Germany");
    expect(canonicalCountry("Moldova", ["Germany"])).toBe("Moldova");
  });
});

describe("consentProblem", () => {
  const questions = [{ id: "traction", label: "Traction", required: false }];
  const offered = consentFields(questions).map((f) => f.key);

  it("needs the hosted form's exact list", () => {
    expect(consentProblem("form", questions, {}, offered)).toBeNull();
    expect(consentProblem("form", questions, {}, offered.slice(1))).toContain("changed");
  });

  it("needs API consent to cover what is sent and nothing unknown", () => {
    const base = offered.filter((k) => !k.startsWith("answers."));
    expect(consentProblem("api", questions, {}, base)).toBeNull();
    expect(consentProblem("api", questions, { traction: "x" }, base)).toContain("answers.traction");
    expect(consentProblem("api", questions, {}, [...base, "salary"])).toContain("salary");
  });
});
