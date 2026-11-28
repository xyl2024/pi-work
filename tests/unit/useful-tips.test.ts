import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIP_KEYS,
  TIP_MAX_LENGTH,
  TIPS_MAX_COUNT,
  parseTips,
  pickNextTipIndex,
  tipsValidationError,
} from "@/lib/shared/useful-tips";

describe("pickNextTipIndex", () => {
  it("returns -1 for an empty list", () => {
    expect(pickNextTipIndex(0, 0)).toBe(-1);
  });

  it("stays on the only tip", () => {
    expect(pickNextTipIndex(0, 1)).toBe(0);
  });

  it("never repeats the current index", () => {
    for (let run = 0; run < 200; run += 1) {
      const current = 2;
      const next = pickNextTipIndex(current, 5);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(5);
      expect(next).not.toBe(current);
    }
  });

  it("covers every other index over many runs", () => {
    const seen = new Set<number>();
    for (let run = 0; run < 500; run += 1) seen.add(pickNextTipIndex(0, 3));
    expect([...seen].sort()).toEqual([1, 2]);
  });
});

describe("tipsValidationError", () => {
  it("accepts undefined and null", () => {
    expect(tipsValidationError(undefined)).toBeNull();
    expect(tipsValidationError(null)).toBeNull();
  });

  it("accepts an array of non-empty strings", () => {
    expect(tipsValidationError(["a", "b"])).toBeNull();
  });

  it("rejects non-array values", () => {
    expect(tipsValidationError("tips")).not.toBeNull();
    expect(tipsValidationError({})).not.toBeNull();
  });

  it("rejects empty and non-string items", () => {
    expect(tipsValidationError(["ok", "   "])).not.toBeNull();
    expect(tipsValidationError(["ok", 1])).not.toBeNull();
  });

  it("rejects oversized lists and items", () => {
    expect(tipsValidationError(Array.from({ length: TIPS_MAX_COUNT + 1 }, () => "x"))).not.toBeNull();
    expect(tipsValidationError(["x".repeat(TIP_MAX_LENGTH + 1)])).not.toBeNull();
  });
});

describe("parseTips", () => {
  it("returns null for non-array input", () => {
    expect(parseTips("x")).toBeNull();
    expect(parseTips(undefined)).toBeNull();
  });

  it("trims, drops empties and dedupes", () => {
    expect(parseTips([" a ", "a", "", "b", 3])).toEqual(["a", "b"]);
  });
});

describe("DEFAULT_TIP_KEYS", () => {
  it("has non-empty keys", () => {
    expect(DEFAULT_TIP_KEYS.length).toBeGreaterThan(0);
    for (const key of DEFAULT_TIP_KEYS) expect(key.trim().length).toBeGreaterThan(0);
  });
});
