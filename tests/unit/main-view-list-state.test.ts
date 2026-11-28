import { describe, expect, it } from "vitest";
import { selectMainViewListPhase } from "@/lib/shared/main-view-list-state";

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
