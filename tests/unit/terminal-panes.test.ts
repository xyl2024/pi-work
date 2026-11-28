import { describe, expect, it } from "vitest";
import { hasLivePane, panesInPhase, prunePanes, type TerminalPaneOwner } from "@/lib/shared/terminal-panes";

type TabFixture = TerminalPaneOwner & { id: number };

const tabs: TabFixture[] = [
  { id: 1, panes: ["1"], sessionIds: { "1": "a" } },
  { id: 2, panes: ["2", "2-b"], sessionIds: { "2": "b", "2-b": "c" } },
];

describe("panesInPhase", () => {
  it("collects panes whose phase matches", () => {
    expect([...panesInPhase(tabs, { "1": "closed", "2": "ready", "2-b": "closed" }, "closed")]).toEqual(["1", "2-b"]);
  });

  it("treats unreported panes as still connecting", () => {
    expect([...panesInPhase(tabs, {}, "connecting")]).toEqual(["1", "2", "2-b"]);
  });

  it("ignores panes that no tab owns", () => {
    expect(panesInPhase(tabs, { ghost: "closed" }, "closed").size).toBe(0);
  });
});

describe("prunePanes", () => {
  it("returns the same array when nothing is removed", () => {
    expect(prunePanes(tabs, new Set())).toBe(tabs);
  });

  it("drops a tab whose only pane is removed", () => {
    const next = prunePanes(tabs, new Set(["1"]));
    expect(next.map((tab) => tab.id)).toEqual([2]);
  });

  it("keeps the surviving pane of a split tab and its session", () => {
    const next = prunePanes(tabs, new Set(["2"]));
    expect(next[1].panes).toEqual(["2-b"]);
    expect(next[1].sessionIds).toEqual({ "2-b": "c" });
  });

  it("unsplit tabs are untouched by identity", () => {
    const next = prunePanes(tabs, new Set(["2"]));
    expect(next[0]).toBe(tabs[0]);
  });
});

describe("hasLivePane", () => {
  it("is true while any pane is not an error", () => {
    expect(hasLivePane(tabs, { "1": "ready", "2": "error", "2-b": "error" })).toBe(true);
  });

  it("is false when every pane failed or there are no tabs", () => {
    expect(hasLivePane(tabs, { "1": "error", "2": "error", "2-b": "error" })).toBe(false);
    expect(hasLivePane([], {})).toBe(false);
  });
});
