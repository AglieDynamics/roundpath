import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, pageQuerySchema, toPage } from "./pagination";

const id = "0b5c6f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

describe("cursors", () => {
  it("round-trips a row id", () => {
    expect(decodeCursor(encodeCursor(id))).toBe(id);
  });

  it("refuses cursors that aren't ours", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(Buffer.from("c1:nope").toString("base64url"))).toBeNull();
  });

  it("splits an over-fetched list into a page and the next cursor", () => {
    const rows = [{ id }, { id: "x" }];
    expect(toPage(rows, 1)).toEqual({ data: [{ id }], nextCursor: encodeCursor(id) });
    expect(toPage(rows, 2).nextCursor).toBeNull();
  });

  it("defaults and bounds the page size", () => {
    expect(pageQuerySchema.parse({}).limit).toBe(25);
    expect(pageQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
  });
});
