import { describe, expect, it } from "vitest";
import { draftFailedNotice } from "./draft-notice";

const reason = "The AI reader stayed unavailable for too long. Try again in a few minutes.";

describe("failed draft email", () => {
  it("sends Snapshot and Pro orderers back to the order to try again", () => {
    expect(draftFailedNotice({ tier: "pro", companyName: "Acme" }, reason)).toEqual({
      subject: "We couldn’t finish your evaluation of Acme",
      lines: [reason, "", "Open the order to try again:"],
    });
  });

  it("tells Premium orderers, investors included, that the review team restarts it", () => {
    const notice = draftFailedNotice({ tier: "premium", companyName: "Acme" }, reason);
    expect(notice.lines).toEqual([reason, "", "Reply to this email and we’ll restart it with the same files.", "", "Open the order:"]);
    expect(notice.lines.join(" ")).not.toContain("to try again");
  });
});
