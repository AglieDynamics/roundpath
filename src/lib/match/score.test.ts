import { describe, expect, it } from "vitest";
import {
  COMPONENT_MAX,
  SCORE_COMPONENTS,
  chequeFit,
  geographyFit,
  inMatchPool,
  isAccelerator,
  isAngelNetwork,
  keywordFit,
  pipelineReasons,
  rankInvestors,
  reasonPills,
  recencyFit,
  scoreInvestor,
  sectorFit,
  stageFit,
  type MatchInput,
  type ScoringContext,
  type ScoringInvestor,
} from "./score";

function investor(overrides: Partial<ScoringInvestor> = {}): ScoringInvestor {
  return {
    id: "ORG-00001",
    name: "Example Ventures",
    type: "VC Fund",
    country: null,
    region: null,
    stageCodes: null,
    sectors: [],
    generalist: false,
    investmentGeography: null,
    chequeMinUsd: null,
    chequeMaxUsd: null,
    fundSizeText: null,
    fundSizeUsdM: null,
    fundYear: null,
    investingNow: null,
    description: null,
    sectorFocusText: null,
    sourceListCount: 1,
    investmentCount: null,
    ...overrides,
  };
}

const input: MatchInput = {
  stage: "seed",
  sectors: [],
  geography: null,
  roundSizeUsd: null,
  keywords: [],
  investorType: "all",
  onlyWithData: false,
};

const context: ScoringContext = { countryRegion: { Germany: "Europe", France: "Europe" }, currentYear: 2026 };

describe("component weights", () => {
  it("add up to 100", () => {
    expect(SCORE_COMPONENTS.reduce((sum, c) => sum + COMPONENT_MAX[c], 0)).toBe(100);
  });
});

describe("stageFit", () => {
  it("gives full points for the exact stage", () => {
    expect(stageFit("seed", investor({ stageCodes: "PS" }))).toEqual({ points: 25, reason: "Seed", missingData: false });
  });

  it("counts Series D+ investors for Series C+", () => {
    expect(stageFit("series_c_plus", investor({ stageCodes: "D" })).points).toBe(25);
  });

  it("gives 20 to early-stage investors for pre-seed to Series A", () => {
    for (const stage of ["pre_seed", "seed", "series_a"] as const) {
      expect(stageFit(stage, investor({ stageCodes: "E" }))).toMatchObject({ points: 20, reason: "Early stage" });
    }
    expect(stageFit("series_b", investor({ stageCodes: "E" })).points).toBe(0);
  });

  it("gives 18 to later-stage or growth investors for Series B and C+", () => {
    expect(stageFit("series_b", investor({ stageCodes: "L" }))).toMatchObject({ points: 18, reason: "Later stage" });
    expect(stageFit("series_c_plus", investor({ stageCodes: "G" })).points).toBe(18);
    expect(stageFit("seed", investor({ stageCodes: "G" })).points).toBe(0);
  });

  it("gives 10 for an adjacent stage", () => {
    expect(stageFit("seed", investor({ stageCodes: "A" }))).toMatchObject({ points: 10, reason: "Adjacent stage" });
    expect(stageFit("series_b", investor({ stageCodes: "C" })).points).toBe(10);
  });

  it("gives nothing for a distant stage", () => {
    expect(stageFit("pre_seed", investor({ stageCodes: "B" }))).toMatchObject({ points: 0, reason: "Different stage" });
  });

  it("gives a neutral 8 when stages are missing", () => {
    expect(stageFit("seed", investor())).toEqual({ points: 8, reason: "Stage not listed", missingData: true });
  });
});

describe("sectorFit", () => {
  it("is neutral 15 when no sector is chosen", () => {
    expect(sectorFit([], investor({ sectors: ["AI"] }))).toEqual({ points: 15, reason: "", missingData: false });
  });

  it("gives 25 when the only chosen sector matches", () => {
    expect(sectorFit(["AI"], investor({ sectors: ["AI", "Fintech"] }))).toMatchObject({ points: 25, reason: "AI" });
  });

  it("gives 25 when two of several chosen sectors match", () => {
    const fitted = sectorFit(["AI", "Fintech", "Consumer"], investor({ sectors: ["Fintech", "AI"] }));
    expect(fitted).toMatchObject({ points: 25, reason: "AI + Fintech" });
  });

  it("gives 18 when one of several chosen sectors matches", () => {
    expect(sectorFit(["AI", "Fintech"], investor({ sectors: ["Fintech"] }))).toMatchObject({ points: 18, reason: "Fintech" });
  });

  it("gives 15 to generalists", () => {
    expect(sectorFit(["AI"], investor({ generalist: true }))).toMatchObject({ points: 15, reason: "Generalist" });
  });

  it("gives a neutral 6 when sectors are missing", () => {
    expect(sectorFit(["AI"], investor())).toEqual({ points: 6, reason: "Sector not listed", missingData: true });
  });

  it("gives nothing for other sectors", () => {
    expect(sectorFit(["AI"], investor({ sectors: ["Proptech"] }))).toMatchObject({ points: 0, reason: "Other sectors" });
  });
});

describe("geographyFit", () => {
  const map = context.countryRegion;

  it("is neutral 15 with no geography", () => {
    expect(geographyFit(null, investor(), map).points).toBe(15);
  });

  it("gives 15 to investors based in the country", () => {
    expect(geographyFit({ kind: "country", value: "Germany" }, investor({ country: "Germany" }), map)).toMatchObject({
      points: 15,
      reason: "Based in Germany",
    });
  });

  it("gives 15 to investors that invest in the country", () => {
    const inv = investor({ country: "France", investmentGeography: "Germany; Austria" });
    expect(geographyFit({ kind: "country", value: "Germany" }, inv, map)).toMatchObject({ points: 15, reason: "Invests in Germany" });
  });

  it("gives 11 to investors in the same region as the country", () => {
    const inv = investor({ country: "France", region: "Europe" });
    expect(geographyFit({ kind: "country", value: "Germany" }, inv, map)).toMatchObject({ points: 11, reason: "Europe" });
  });

  it("gives 15 to investors in the region and 12 to those investing there", () => {
    expect(geographyFit({ kind: "region", value: "Europe" }, investor({ region: "Europe" }), map).points).toBe(15);
    const inv = investor({ region: "North America", investmentGeography: "Central and Eastern Europe" });
    expect(geographyFit({ kind: "region", value: "Europe" }, inv, map)).toMatchObject({ points: 12, reason: "Invests in Europe" });
  });

  it("gives 9 to global investors", () => {
    const inv = investor({ region: "Asia", investmentGeography: "Global" });
    expect(geographyFit({ kind: "region", value: "Europe" }, inv, map)).toMatchObject({ points: 9, reason: "Global" });
  });

  it("gives a neutral 4 when location is missing", () => {
    expect(geographyFit({ kind: "region", value: "Europe" }, investor(), map)).toEqual({
      points: 4,
      reason: "Location not listed",
      missingData: true,
    });
  });

  it("gives nothing elsewhere", () => {
    expect(geographyFit({ kind: "country", value: "Germany" }, investor({ region: "Asia" }), map)).toMatchObject({
      points: 0,
      reason: "Other geography",
    });
  });
});

describe("chequeFit", () => {
  it("is neutral 8 without a round size", () => {
    expect(chequeFit(null, investor({ chequeMinUsd: 100_000 })).points).toBe(8);
  });

  it("gives 15 when the cheque covers 5% to 60% of the round", () => {
    const inv = investor({ chequeMinUsd: 250_000, chequeMaxUsd: 1_000_000 });
    expect(chequeFit(1_500_000, inv)).toMatchObject({ points: 15, reason: "Cheque $250K–$1M" });
  });

  it("treats a missing maximum as a single cheque size", () => {
    expect(chequeFit(1_000_000, investor({ chequeMinUsd: 100_000 }))).toMatchObject({ points: 15, reason: "Cheque $100K" });
  });

  it("gives 7 for a stretch", () => {
    // Round $1M: the fit band is $50K–$600K; the stretch band is $16.7K–$1.8M.
    expect(chequeFit(1_000_000, investor({ chequeMinUsd: 1_000_000, chequeMaxUsd: 1_500_000 }))).toMatchObject({
      points: 7,
      reason: "Cheque a stretch",
    });
  });

  it("says whether the cheque is too large or too small", () => {
    expect(chequeFit(500_000, investor({ chequeMinUsd: 5_000_000, chequeMaxUsd: 20_000_000 }))).toMatchObject({
      points: 0,
      reason: "Cheque too large",
    });
    expect(chequeFit(50_000_000, investor({ chequeMinUsd: 10_000, chequeMaxUsd: 50_000 }))).toMatchObject({
      points: 0,
      reason: "Cheque too small",
    });
  });

  it("falls back to fund size: 11 when 0.5%–5% of the fund fits, else 3", () => {
    const fund = investor({ fundSizeUsdM: 100, fundSizeText: "$100M" });
    expect(chequeFit(2_000_000, fund)).toMatchObject({ points: 11, reason: "$100M fund" });
    expect(chequeFit(500_000_000, fund)).toMatchObject({ points: 3, reason: "$100M fund" });
  });

  it("formats the fund size when the source text is missing", () => {
    expect(chequeFit(2_000_000, investor({ fundSizeUsdM: 50 })).reason).toBe("$50M fund");
  });

  it("gives a neutral 5 when cheque and fund are missing", () => {
    expect(chequeFit(1_000_000, investor())).toEqual({ points: 5, reason: "", missingData: true });
  });
});

describe("recencyFit", () => {
  it("uses the investing-now flag first", () => {
    expect(recencyFit(investor({ investingNow: true, fundYear: 2001 }), 2026)).toMatchObject({ points: 10, reason: "Investing now" });
    expect(recencyFit(investor({ investingNow: false, fundYear: 2025 }), 2026)).toMatchObject({ points: 0, reason: "Not taking deals" });
  });

  it("scores fund vintages against the current year", () => {
    expect(recencyFit(investor({ fundYear: 2022 }), 2026)).toMatchObject({ points: 10, reason: "2022 fund" });
    expect(recencyFit(investor({ fundYear: 2021 }), 2026).points).toBe(6);
    expect(recencyFit(investor({ fundYear: 2019 }), 2026).points).toBe(6);
    expect(recencyFit(investor({ fundYear: 2018 }), 2026).points).toBe(3);
    expect(recencyFit(investor({ fundYear: 2023 }), 2027).points).toBe(10);
    expect(recencyFit(investor({ fundYear: 2022 }), 2027).points).toBe(6);
  });

  it("gives a neutral 4 without a vintage", () => {
    expect(recencyFit(investor(), 2026)).toEqual({ points: 4, reason: "", missingData: true });
  });
});

describe("keywordFit", () => {
  it("is 0 without keywords", () => {
    expect(keywordFit([], investor()).points).toBe(0);
  });

  it("gives 5 per keyword found in name, description or stated focus, up to 10", () => {
    const inv = investor({ name: "Data Partners", description: "Backs developer tools.", sectorFocusText: "Infrastructure" });
    expect(keywordFit(["developer tools"], inv)).toMatchObject({ points: 5, reason: "“developer tools”" });
    expect(keywordFit(["data", "infrastructure", "developer tools"], inv)).toMatchObject({
      points: 10,
      reason: "“data”, “infrastructure”, “developer tools”",
    });
    expect(keywordFit(["robotics"], inv)).toMatchObject({ points: 0, reason: "" });
  });
});

describe("scoreInvestor", () => {
  it("adds the six components in order", () => {
    const inv = investor({
      stageCodes: "S",
      sectors: ["AI"],
      country: "Germany",
      region: "Europe",
      chequeMinUsd: 100_000,
      chequeMaxUsd: 500_000,
      fundYear: 2024,
      description: "Seed investor in AI infrastructure",
    });
    const scored = scoreInvestor(
      { ...input, sectors: ["AI"], geography: { kind: "country", value: "Germany" }, roundSizeUsd: 1_500_000, keywords: ["infrastructure", "ai"] },
      inv,
      context,
    );
    expect(scored.parts.map((p) => [p.component, p.points])).toEqual([
      ["stage", 25],
      ["sector", 25],
      ["geography", 15],
      ["cheque", 15],
      ["recency", 10],
      ["keywords", 10],
    ]);
    expect(scored.score).toBe(100);
  });

  it("gives a sparse record a low but non-zero score", () => {
    const scored = scoreInvestor({ ...input, sectors: ["AI"], geography: { kind: "region", value: "Europe" }, roundSizeUsd: 1_000_000 }, investor(), context);
    expect(scored.score).toBe(8 + 6 + 4 + 5 + 4 + 0);
  });
});

describe("investor types", () => {
  it("recognises accelerators that are only accelerators", () => {
    expect(isAccelerator("Accelerator")).toBe(true);
    expect(isAccelerator("University / Alumni Fund + Accelerator")).toBe(true);
    expect(isAccelerator("VC Fund + Accelerator")).toBe(false);
    expect(isAccelerator("Angel Network + Accelerator")).toBe(false);
  });

  it("recognises angel networks", () => {
    expect(isAngelNetwork("Angel Network + VC Fund")).toBe(true);
    expect(isAngelNetwork("VC Fund")).toBe(false);
  });

  it("filters the pool by type and data", () => {
    const accelerator = investor({ type: "Accelerator", stageCodes: "P" });
    const bare = investor({ type: "VC Fund" });
    const generalist = investor({ type: "VC Fund", generalist: true });
    expect(inMatchPool({ ...input, investorType: "accelerators" }, accelerator)).toBe(true);
    expect(inMatchPool({ ...input, investorType: "funds" }, accelerator)).toBe(false);
    expect(inMatchPool({ ...input, investorType: "angels" }, accelerator)).toBe(false);
    expect(inMatchPool({ ...input, onlyWithData: true }, bare)).toBe(false);
    expect(inMatchPool({ ...input, onlyWithData: true }, generalist)).toBe(true);
    expect(inMatchPool({ ...input, onlyWithData: false }, bare)).toBe(true);
  });
});

describe("rankInvestors", () => {
  const strong = investor({ id: "ORG-3", stageCodes: "S", sectors: ["AI"], fundYear: 2025, investingNow: true });
  const weak = investor({ id: "ORG-1", stageCodes: "B" });
  const tiedMoreSources = investor({ id: "ORG-2", stageCodes: "B", sourceListCount: 3 });
  const tiedMoreDeals = investor({ id: "ORG-4", stageCodes: "B", sourceListCount: 3, investmentCount: 40 });

  it("sorts by score, then source lists, then investments, then id", () => {
    const outcome = rankInvestors({ ...input, sectors: ["AI"] }, [weak, tiedMoreSources, strong, tiedMoreDeals], context, 10);
    expect(outcome.top.map((s) => s.investor.id)).toEqual(["ORG-3", "ORG-4", "ORG-2", "ORG-1"]);
  });

  it("counts investors in view and strong matches, and keeps the top `limit`", () => {
    const outcome = rankInvestors({ ...input, sectors: ["AI"] }, [weak, strong, tiedMoreSources], context, 1);
    expect(outcome.inView).toBe(3);
    expect(outcome.strong).toBe(1);
    expect(outcome.top).toHaveLength(1);
    expect(outcome.top[0]?.investor.id).toBe("ORG-3");
  });

  it("leaves out investors outside the pool", () => {
    const outcome = rankInvestors({ ...input, onlyWithData: true }, [weak, investor({ id: "ORG-9" })], context, 30);
    expect(outcome.inView).toBe(1);
  });
});

describe("reasons", () => {
  const parts = scoreInvestor(
    { ...input, sectors: ["AI"], geography: { kind: "region", value: "Europe" }, roundSizeUsd: 1_000_000 },
    investor({ stageCodes: "S", sectors: ["Proptech"], fundYear: 2010 }),
    context,
  ).parts;

  it("shows fits of 10+ and gaps of 4 or less, but not missing data", () => {
    expect(reasonPills(parts)).toEqual({ fits: ["Seed"], gaps: ["Other sectors", "2010 fund"] });
  });

  it("passes every labelled component to the pipeline", () => {
    expect(pipelineReasons(parts)).toEqual([
      { label: "Seed", points: 25 },
      { label: "Other sectors", points: 0 },
      { label: "Location not listed", points: 4 },
      { label: "2010 fund", points: 3 },
    ]);
  });
});
