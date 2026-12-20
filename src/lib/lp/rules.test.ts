import { describe, expect, it } from "vitest";
import { letterRecipients } from "./rules";

const commitments = [
  { lpId: "a", vehicleId: "fund-1", committedOn: "2026-02-01" },
  { lpId: "b", vehicleId: "fund-1", committedOn: "2026-11-15" },
  { lpId: "c", vehicleId: "fund-2", committedOn: "2026-01-10" },
];

describe("letterRecipients", () => {
  it("sends a past quarter's letter only to LPs of its vehicle committed by its as-of date", () => {
    const q3 = { vehicleId: "fund-1", figures: { as_of: "2026-09-30" } };
    expect(letterRecipients(q3, commitments).map((c) => c.lpId)).toEqual(["a"]);
  });

  it("includes an LP committed on the as-of date itself", () => {
    const q4 = { vehicleId: "fund-1", figures: { as_of: "2026-11-15" } };
    expect(letterRecipients(q4, commitments).map((c) => c.lpId)).toEqual(["a", "b"]);
  });

  it("sends a letter without a frozen as-of date to every LP of its vehicle", () => {
    expect(letterRecipients({ vehicleId: "fund-1", figures: {} }, commitments).map((c) => c.lpId)).toEqual(["a", "b"]);
  });
});
