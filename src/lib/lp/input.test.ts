import { describe, expect, it } from "vitest";
import { flowInputSchema, offerInputSchema, parseRecipients, templateInputSchema } from "./input";
import { inviteeResponse, offerState, portalInviteProblem, portalState } from "./rules";

const TODAY = "2026-12-13";
const LP_A = "11111111-1111-4111-8111-111111111111";
const LP_B = "22222222-2222-4222-8222-222222222222";
const VEHICLE = "33333333-3333-4333-8333-333333333333";

function flow(overrides: Record<string, unknown> = {}) {
  return {
    vehicleId: VEHICLE,
    kind: "capital_call",
    settled: false,
    flowDate: "2026-12-10",
    dueDate: "2026-12-24",
    note: "",
    sendNotices: true,
    allocations: [
      { lpId: LP_A, amount: "100k" },
      { lpId: LP_B, amount: "" },
    ],
    ...overrides,
  };
}

describe("flowInputSchema", () => {
  it("keeps only LPs with an amount", () => {
    const parsed = flowInputSchema(TODAY).parse(flow());
    expect(parsed.allocations).toEqual([{ lpId: LP_A, amount: 100_000 }]);
    expect(parsed.dueDate).toBe("2026-12-24");
  });

  it("needs a due date on or after the notice date while pending", () => {
    expect(flowInputSchema(TODAY).safeParse(flow({ dueDate: "" })).success).toBe(false);
    expect(flowInputSchema(TODAY).safeParse(flow({ dueDate: "2026-12-01" })).success).toBe(false);
  });

  it("drops the due date when recorded as already settled", () => {
    const parsed = flowInputSchema(TODAY).parse(flow({ settled: true, dueDate: "" }));
    expect(parsed.dueDate).toBeNull();
  });

  it("rejects future dates, duplicate LPs and all-zero allocations", () => {
    expect(flowInputSchema(TODAY).safeParse(flow({ flowDate: "2026-12-14" })).success).toBe(false);
    expect(
      flowInputSchema(TODAY).safeParse(flow({ allocations: [{ lpId: LP_A, amount: "1" }, { lpId: LP_A, amount: "2" }] })).success,
    ).toBe(false);
    expect(flowInputSchema(TODAY).safeParse(flow({ allocations: [{ lpId: LP_A, amount: "0" }] })).success).toBe(false);
  });
});

describe("templateInputSchema", () => {
  it("rejects placeholders the kind doesn't have", () => {
    const result = templateInputSchema.safeParse({ kind: "quarterly_letter", body: "Dear {{lp_name}}" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("{{lp_name}}");
    expect(templateInputSchema.safeParse({ kind: "capital_account", body: "Dear {{lp_name}}" }).success).toBe(true);
  });
});

describe("offerInputSchema", () => {
  const offer = {
    dealId: VEHICLE,
    title: "Acme seed co-invest",
    summary: "Seed round",
    allocation: "500k",
    minimumTicket: "25k",
    currency: "EUR",
    deadline: "2026-12-31",
  };

  it("parses amounts and the deadline", () => {
    expect(offerInputSchema(TODAY).parse(offer)).toMatchObject({ allocation: 500_000, minimumTicket: 25_000, deadline: "2026-12-31" });
  });

  it("rejects a past deadline and a minimum above the allocation", () => {
    expect(offerInputSchema(TODAY).safeParse({ ...offer, deadline: "2026-12-01" }).success).toBe(false);
    expect(offerInputSchema(TODAY).safeParse({ ...offer, minimumTicket: "600k" }).success).toBe(false);
  });
});

describe("parseRecipients", () => {
  it("reads names with emails and bare emails, once per address", () => {
    expect(parseRecipients("Ada Lovelace <ADA@example.test>\n\nbob@example.test\nada@example.test")).toEqual({
      ok: true,
      recipients: [
        { name: "Ada Lovelace", email: "ada@example.test" },
        { name: "bob", email: "bob@example.test" },
      ],
    });
  });

  it("returns the lines it couldn't read", () => {
    expect(parseRecipients("not an email\nok@example.test")).toEqual({ ok: false, invalid: ["not an email"] });
  });
});

describe("state rules", () => {
  const now = new Date("2026-12-13T12:00:00Z");

  it("tracks portal access through invite, expiry and acceptance", () => {
    expect(portalState({ userId: null, inviteTokenHash: null, invitedAt: null }, now)).toBe("none");
    expect(portalState({ userId: null, inviteTokenHash: "h", invitedAt: new Date("2026-12-01T12:00:00Z") }, now)).toBe("invited");
    expect(portalState({ userId: null, inviteTokenHash: "h", invitedAt: new Date("2026-11-29T11:00:00Z") }, now)).toBe("expired");
    expect(portalState({ userId: "u", inviteTokenHash: null, invitedAt: null }, now)).toBe("active");
  });

  it("checks a portal invite's expiry and email", () => {
    const invitedAt = new Date("2026-12-01T12:00:00Z");
    expect(portalInviteProblem({ email: "Ada@Example.test", invitedAt }, "ada@example.test", now)).toBeNull();
    expect(portalInviteProblem({ email: "ada@example.test", invitedAt }, "bob@example.test", now)).toBe("wrong_email");
    expect(portalInviteProblem({ email: "ada@example.test", invitedAt }, "ada@example.test", new Date("2026-12-15T12:00:00Z"))).toBe("expired");
  });

  it("closes offers when closed or after the deadline day", () => {
    expect(offerState({ closedAt: null, deadline: "2026-12-13" }, TODAY)).toBe("open");
    expect(offerState({ closedAt: null, deadline: "2026-12-12" }, TODAY)).toBe("past_deadline");
    expect(offerState({ closedAt: now, deadline: null }, TODAY)).toBe("closed");
  });

  it("summarises an invitee's response", () => {
    expect(inviteeResponse({ respondedAt: now, declined: false, viewedAt: now })).toBe("committed");
    expect(inviteeResponse({ respondedAt: now, declined: true, viewedAt: now })).toBe("declined");
    expect(inviteeResponse({ respondedAt: null, declined: false, viewedAt: now })).toBe("viewed");
    expect(inviteeResponse({ respondedAt: null, declined: false, viewedAt: null })).toBe("not_opened");
  });
});
