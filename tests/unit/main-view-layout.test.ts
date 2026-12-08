import { describe, expect, it } from "vitest";
import {
  MAIN_VIEW_LIST_WIDTH,
  MAIN_VIEW_SPLIT_MIN_WIDTH,
  resolveMainViewLayout,
  resolveMainViewStage,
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

  it("stacks phone-width containers before any detail is chosen", () => {
    expect(resolveMainViewStage({ width: 360, hasFull: false, hasDetail: false })).toBe("list");
    expect(resolveMainViewStage({ width: 412, hasFull: false, hasDetail: false })).toBe("list");
  });

  it("shows only the detail column once a phone-width main view has a selection", () => {
    expect(resolveMainViewStage({ width: 360, hasFull: false, hasDetail: true })).toBe("detail");
  });

  it("keeps both columns when the container is wide enough for a split", () => {
    expect(resolveMainViewStage({ width: 900, hasFull: false, hasDetail: false })).toBe("split");
    expect(resolveMainViewStage({ width: 900, hasFull: false, hasDetail: true })).toBe("split");
  });

  it("lets a full-bleed page win over both columns", () => {
    expect(resolveMainViewStage({ width: 360, hasFull: true, hasDetail: true })).toBe("full");
    expect(resolveMainViewStage({ width: 900, hasFull: true, hasDetail: false })).toBe("full");
  });

  it("exports positive layout constants", () => {
    expect(MAIN_VIEW_SPLIT_MIN_WIDTH).toBeGreaterThan(0);
    expect(MAIN_VIEW_LIST_WIDTH).toBeGreaterThan(0);
  });
});
