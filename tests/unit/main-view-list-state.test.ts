import { describe, expect, it } from "vitest";
import {
  mainViewListRowIds,
  mainViewListSettled,
  selectMainViewContentPhase,
  selectMainViewListPhase,
} from "@/lib/shared/main-view-list-state";

const loaded = { loaded: true, error: null as string | null, totalCount: 0, visibleCount: 0, query: "" };

describe("selectMainViewListPhase", () => {
  it("is loading until the list has loaded", () => {
    expect(selectMainViewListPhase({ ...loaded, loaded: false })).toBe("loading");
    expect(selectMainViewListPhase({ ...loaded, loaded: false, error: "boom" })).toBe("loading");
  });

  it("puts an error ahead of every empty shape", () => {
    expect(selectMainViewListPhase({ ...loaded, error: "boom" })).toBe("error");
    expect(selectMainViewListPhase({ ...loaded, error: "boom", query: "report" })).toBe("error");
    expect(selectMainViewListPhase({ ...loaded, error: "boom", totalCount: 5 })).toBe("error");
  });

  it("is empty when the view has never had anything and nothing is being searched for", () => {
    expect(selectMainViewListPhase({ ...loaded, query: "   " })).toBe("empty");
  });

  it("is no-match when a search finds nothing in an empty view", () => {
    expect(selectMainViewListPhase({ ...loaded, query: "report" })).toBe("no-match");
  });

  it("is no-match when the filter hides every row of an otherwise filled list", () => {
    expect(selectMainViewListPhase({ ...loaded, totalCount: 5, query: "report" })).toBe("no-match");
    expect(selectMainViewListPhase({ ...loaded, totalCount: 5, visibleCount: 0 })).toBe("no-match");
  });

  it("is ready as soon as one row survives", () => {
    expect(selectMainViewListPhase({ ...loaded, totalCount: 5, visibleCount: 1 })).toBe("ready");
    expect(selectMainViewListPhase({ ...loaded, totalCount: 5, visibleCount: 2, query: "repo" })).toBe("ready");
  });
});

describe("mainViewListSettled", () => {
  it("counts a finished load as settled", () => {
    expect(mainViewListSettled(true, null)).toBe(true);
  });

  it("counts a failed load as settled so the error phase can win", () => {
    expect(mainViewListSettled(false, "boom")).toBe(true);
  });

  it("leaves a running load unsettled", () => {
    expect(mainViewListSettled(false, null)).toBe(false);
  });
});

describe("selectMainViewContentPhase", () => {
  it("is loading before the content has arrived", () => {
    expect(selectMainViewContentPhase({ loaded: false, error: null })).toBe("loading");
  });

  it("is ready once the content has loaded", () => {
    expect(selectMainViewContentPhase({ loaded: true, error: null })).toBe("ready");
  });

  it("puts an error ahead of stale content", () => {
    expect(selectMainViewContentPhase({ loaded: false, error: "boom" })).toBe("error");
    expect(selectMainViewContentPhase({ loaded: true, error: "boom" })).toBe("error");
  });
});

describe("mainViewListRowIds", () => {
  it("keeps the flat order of an ungrouped list", () => {
    expect(mainViewListRowIds([], ["b", "a", "c"])).toEqual(["b", "a", "c"]);
  });

  it("walks the groups in render order", () => {
    const groups = [{ ids: ["a", "b"] }, { ids: ["c"] }, { ids: ["d", "e"] }];
    expect(mainViewListRowIds(groups, [])).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("is empty when there is nothing to walk", () => {
    expect(mainViewListRowIds([], [])).toEqual([]);
    expect(mainViewListRowIds([{ ids: [] }], ["a"])).toEqual([]);
  });
});
