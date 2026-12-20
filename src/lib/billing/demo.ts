/** Investor Fund demo requests. Shared by the form and the server action. */

export const AUM_BANDS = ["under_10m", "10m_50m", "50m_250m", "over_250m"] as const;

export type AumBand = (typeof AUM_BANDS)[number];

export const AUM_BAND_LABEL: Record<AumBand, string> = {
  under_10m: "Under €10M",
  "10m_50m": "€10M to €50M",
  "50m_250m": "€50M to €250M",
  over_250m: "Over €250M",
};
