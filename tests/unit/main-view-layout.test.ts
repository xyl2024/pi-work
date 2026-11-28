import { describe, expect, it } from "vitest";
import {
  MAIN_VIEW_LIST_WIDTH,
  MAIN_VIEW_SPLIT_MIN_WIDTH,
  resolveMainViewLayout,
} from "@/lib/shared/main-view-layout";

describe("resolveMainViewLayout", () => {
  it("stays split before the first measurement", () => {
    expect(resolveMainViewLayout(null)).toBe("split");
  });

  it("stacks a narrow main view container", () => {
    expect(resolveMainViewLayout(0)).toBe("stacked");
    expect(resolveMainViewLayout(719)).toBe("stacked");
  });

  it("splits once the main view container reaches the breakpoint", () => {
    expect(resolveMainViewLayout(720)).toBe("split");
    expect(resolveMainViewLayout(721)).toBe("split");
  });

  it("exports positive layout constants", () => {
    expect(MAIN_VIEW_SPLIT_MIN_WIDTH).toBeGreaterThan(0);
    expect(MAIN_VIEW_LIST_WIDTH).toBeGreaterThan(0);
  });
});
