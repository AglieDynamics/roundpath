import { describe, expect, it } from "vitest";
import { bearerToken, formatApiKey, parseApiKey } from "./key-format";

const secret = "A".repeat(43);

describe("API keys", () => {
  it("round-trips a key and its prefix", () => {
    const { key, prefix } = formatApiKey("test", "Ab3dEf9h", secret);
    expect(key).toBe(`rp_test_Ab3dEf9h_${secret}`);
    expect(parseApiKey(key)).toEqual({ env: "test", prefix });
  });

  it("refuses anything else", () => {
    expect(parseApiKey("rp_prod_Ab3dEf9h_" + secret)).toBeNull();
    expect(parseApiKey("rp_live_short_" + secret)).toBeNull();
    expect(parseApiKey("sk_live_123")).toBeNull();
  });

  it("reads bearer tokens", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("bearer abc ")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
