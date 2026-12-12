import { describe, expect, it } from "vitest";
import { EMPTY_READING, formatTodayTokens, todayUsageReading } from "@/lib/shared/status-bar-format";

describe("formatTodayTokens", () => {
  it("groups thousands in threes", () => {
    expect(formatTodayTokens(97_475_055)).toBe("97,475,055");
    expect(formatTodayTokens(12_345)).toBe("12,345");
    expect(formatTodayTokens(999)).toBe("999");
  });

  it("keeps a real zero visible as zero", () => {
    expect(formatTodayTokens(0)).toBe("0");
  });

  it("collapses values that cannot be a token count to zero", () => {
    expect(formatTodayTokens(-1)).toBe("0");
    expect(formatTodayTokens(Number.NaN)).toBe("0");
    expect(formatTodayTokens(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("EMPTY_READING", () => {
  it("is the em dash the status bar shows when a reading is missing", () => {
    expect(EMPTY_READING).toBe("—");
  });
});

const cny = (usd: number): string => `¥${(usd * 7.1).toFixed(4)}`;

describe("todayUsageReading", () => {
  it("groups the tokens and formats the cost through the injected formatter", () => {
    expect(todayUsageReading({ tokens: 97_475_055, cost: 0.1688 }, cny)).toEqual({
      tokens: "97,475,055",
      cost: "¥1.1985",
    });
  });

  it("keeps the usd formatter when that is what the caller injects", () => {
    const usd = (value: number): string => `$${value.toFixed(4)}`;
    expect(todayUsageReading({ tokens: 12_345, cost: 0.05 }, usd).cost).toBe("$0.0500");
  });

  it("reads a real zero as zero, not as missing", () => {
    expect(todayUsageReading({ tokens: 0, cost: 0 }, cny)).toEqual({ tokens: "0", cost: "¥0.0000" });
  });

  it("shows the empty reading for both fields when there is no data at all", () => {
    expect(todayUsageReading(null, cny)).toEqual({ tokens: EMPTY_READING, cost: EMPTY_READING });
  });
});
