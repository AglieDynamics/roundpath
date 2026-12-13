/**
 * Test fixtures: the RoundPath.tech example from the original Evaluate page (`EX`), with the
 * agent output Claude produced from the 15-slide deck. Expected values in the tests were
 * computed by running the original page's engine on these inputs. Imported by tests only.
 */
import type { EvaluationInputs } from "@/db/schema/evaluation";
import {
  DIMENSION_IDS,
  DIMENSIONS,
  type Confidence,
  type DataStatus,
  type DimensionId,
  type DimensionJudgement,
  type EvidenceStatus,
  type Judgement,
  type KillSwitchOutcome,
  type ReaderKillSwitchId,
} from "./engine";

export const EX_INPUTS: EvaluationInputs = {
  company: "RoundPath.tech",
  stage: "pre_seed",
  overlays: ["saas", "marketplace"],
  currency: "EUR",
  roundSize: 1_500_000,
  preMoney: null,
  cash: 0,
  plan: {
    revenue: [985, 3908, 10887, 19684, 27538],
    grossMargin: [0.65, 0.75, 0.8, 0.81, 0.82],
    opex: [1250, 2450, 5200, 7400, 9600],
  },
  arrYear1: 1729,
  unit: { arpa: 99, churn: null, cac: 772 },
  peerMultiple: 4,
  peerMultipleSource: "TEST PARAMETER, not market data",
  qualitative: { general: 3, market: 3, management: 3, sales: 2, purchasing: 3, product: 3, financial: 2 },
};

type LegacySub = [id: string, score: number | null, dataStatus: DataStatus, status: EvidenceStatus];
const P: DataStatus = "present";
const AE: DataStatus = "absent_expected";
const AN: DataStatus = "absent_not_expected";

const EX_DIMS: Record<DimensionId, [Confidence, LegacySub[]]> = {
  D1: ["low", [["1.1", 2, AN, "claimed"], ["1.2", 2, AN, "claimed"], ["1.3", 3, AN, "derived"], ["1.4", 3, P, "claimed"], ["1.5", 2, AN, "claimed"], ["1.6", 2, AN, "claimed"]]],
  D2: ["medium", [["2.1", 2, P, "claimed"], ["2.2", 3, P, "claimed"], ["2.3", 4, P, "derived"], ["2.4", 4, P, "derived"], ["2.5", 4, P, "claimed"], ["2.6", 2, AE, "claimed"], ["2.7", 3, P, "claimed"]]],
  D3: ["medium", [["3.1", 3, P, "claimed"], ["3.2", 3, P, "claimed"], ["3.3", 2, P, "claimed"], ["3.4", 4, P, "verified"], ["3.5", null, P, "derived"]]],
  D4: ["medium", [["4.1", 2, P, "claimed"], ["4.2", 2, P, "claimed"], ["4.3", 1, P, "claimed"], ["4.4", 2, P, "claimed"], ["4.5", 3, P, "claimed"]]],
  D5: ["medium", [["5.1", 3, P, "claimed"], ["5.2", 3, P, "claimed"], ["5.3", 3, AN, "claimed"], ["5.4", 3, P, "claimed"], ["5.5", 2, AE, "claimed"], ["5.6", 3, AN, "claimed"]]],
  D6: ["low", [["6.1", 1, AE, "claimed"], ["6.2", 1, AE, "claimed"], ["6.3", 2, AE, "claimed"], ["6.4", null, P, "derived"], ["6.5", 2, AE, "claimed"], ["6.6", 3, AN, "claimed"]]],
  D7: ["low", [["7.1", 3, AN, "claimed"], ["7.2", 3, AN, "claimed"], ["7.3", 2, P, "claimed"], ["7.4", 3, P, "claimed"], ["7.5", 4, P, "derived"]]],
  D8: ["medium", [["8.1", 2, P, "claimed"], ["8.2", 2, P, "claimed"], ["8.3", 2, P, "claimed"], ["8.4", 3, AN, "claimed"], ["8.5", 3, P, "claimed"], ["8.6", 2, AE, "claimed"], ["8.7", 3, P, "claimed"]]],
};

const EX_KILLS: [ReaderKillSwitchId, KillSwitchOutcome][] = [
  ["K1", "pass"],
  ["K2", "untested"],
  ["K3", "untested"],
  ["K4", "untested"],
  ["K7", "not_applicable"],
  ["K9", "untested"],
];

function judgementFrom(dims: Record<DimensionId, [Confidence, LegacySub[]]>, kills = EX_KILLS): Judgement {
  const dimensions = {} as Record<DimensionId, DimensionJudgement>;
  for (const d of DIMENSION_IDS) {
    const [confidence, subs] = dims[d];
    dimensions[d] = {
      confidence,
      strengths: [],
      subScores: subs.map(([id, score, dataStatus, status]) => ({ id, score, dataStatus, status, evidence: `${id} evidence`, claimIds: [] })),
    };
  }
  return {
    dimensions,
    killSwitches: Object.fromEntries(kills.map(([id, result]) => [id, { result, evidence: `${id} evidence`, claimIds: [] }])),
  };
}

/** Every rubric criterion scored the same, present, with one confidence. */
export function uniformJudgement(score: number, confidence: Confidence): Judgement {
  const dims = {} as Record<DimensionId, [Confidence, LegacySub[]]>;
  for (const d of DIMENSION_IDS) {
    dims[d] = [confidence, DIMENSIONS[d].criteria.map((c): LegacySub => [c.id, score, P, "claimed"])];
  }
  return judgementFrom(dims, []);
}

export const EX = judgementFrom(EX_DIMS);
