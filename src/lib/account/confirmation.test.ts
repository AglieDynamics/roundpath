import { describe, expect, it } from "vitest";
import { confirmsEmail, confirmsWorkspaceName } from "./confirmation";

describe("deletion confirmation", () => {
  it("accepts the email in any case, with stray spaces", () => {
    expect(confirmsEmail("  Ana@Founder.TEST ", "ana@founder.test")).toBe(true);
    expect(confirmsEmail("ana@founder.tes", "ana@founder.test")).toBe(false);
    expect(confirmsEmail("", "ana@founder.test")).toBe(false);
  });

  it("needs the workspace name exactly", () => {
    expect(confirmsWorkspaceName(" Acme Robotics ", "Acme Robotics")).toBe(true);
    expect(confirmsWorkspaceName("acme robotics", "Acme Robotics")).toBe(false);
    expect(confirmsWorkspaceName("", "Acme Robotics")).toBe(false);
  });
});
