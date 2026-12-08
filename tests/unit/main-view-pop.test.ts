import { describe, expect, it } from "vitest";
import { resolveMainViewPop } from "@/lib/shared/main-view-pop";

describe("resolveMainViewPop", () => {
  it("leaves a full-bleed page first", () => {
    expect(resolveMainViewPop({ hasFull: true, hasDetail: true })).toBe("exit-full");
    expect(resolveMainViewPop({ hasFull: true, hasDetail: false })).toBe("exit-full");
  });

  it("clears the detail before leaving the list", () => {
    expect(resolveMainViewPop({ hasFull: false, hasDetail: true })).toBe("clear-detail");
  });

  it("asks the caller to leave the main view only from the list", () => {
    expect(resolveMainViewPop({ hasFull: false, hasDetail: false })).toBe("exit-view");
  });
});
