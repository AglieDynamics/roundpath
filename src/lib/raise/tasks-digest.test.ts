import { describe, expect, it } from "vitest";
import { digestEmail, tasksForMember, type DigestMember, type DigestTask } from "./tasks-digest";

const owner: DigestMember = { userId: "u1", email: "owner@acme.com", role: "owner" };
const viewer: DigestMember = { userId: "u3", email: "viewer@acme.com", role: "viewer" };

const tasks: DigestTask[] = [
  { title: "Send the data room", dueDate: "2026-12-11", assigneeId: "u1", investorName: "Northfield Capital" },
  { title: "Prepare the board update", dueDate: "2026-12-09", assigneeId: null, investorName: null },
  { title: "Call the angel syndicate", dueDate: "2026-12-10", assigneeId: "u2", investorName: null },
  { title: "Read the term sheet", dueDate: "2026-12-11", assigneeId: "u3", investorName: null },
];

describe("tasksForMember", () => {
  it("gives members their own and unassigned tasks", () => {
    expect(tasksForMember(owner, tasks).map((t) => t.title)).toEqual(["Send the data room", "Prepare the board update"]);
  });

  it("gives viewers only tasks assigned to them", () => {
    expect(tasksForMember(viewer, tasks).map((t) => t.title)).toEqual(["Read the term sheet"]);
  });
});

describe("digestEmail", () => {
  it("lists tasks oldest first with the investor and how late they are", () => {
    const email = digestEmail({
      workspaceName: "Acme Robotics",
      tasks: tasksForMember(owner, tasks),
      today: "2026-12-11",
      tasksUrl: "https://app.roundpath.tech/w/acme/raise/tasks",
    });
    expect(email.subject).toBe("2 tasks due today for Acme Robotics");
    expect(email.text).toContain("You have 2 open tasks in Acme Robotics that are due today or overdue:");
    const first = email.text.indexOf("Prepare the board update, overdue since 9 Dec 2026");
    const second = email.text.indexOf("Send the data room (Northfield Capital), due today");
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(email.text).toContain("Open your tasks: https://app.roundpath.tech/w/acme/raise/tasks");
  });

  it("uses the singular for one task", () => {
    const email = digestEmail({
      workspaceName: "Acme",
      tasks: [tasks[0]!],
      today: "2026-12-11",
      tasksUrl: "https://x.test/t",
    });
    expect(email.subject).toBe("1 task due today for Acme");
    expect(email.text).toContain("1 open task in Acme that is due");
  });
});
