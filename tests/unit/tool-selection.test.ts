import { describe, expect, it } from "vitest";
import {
  buildToolChecklistRows,
  declarableToolNames,
  expandToolPatterns,
  isDeclarableTool,
  isRetainableTool,
  mergeActiveToolNames,
  summarizeToolSelection,
} from "@/lib/shared/tool-selection";
import type { ToolExposure } from "@/lib/shared/types";

describe("tool-selection: declarable tools", () => {
  it("treats an absent exposure as direct (pi's own default)", () => {
    expect(isDeclarableTool({})).toBe(true);
    expect(isDeclarableTool({ exposure: "direct" })).toBe(true);
    expect(isDeclarableTool({ exposure: "model-only" })).toBe(true);
  });

  it("excludes the discoverable and hidden exposures", () => {
    const exposures: ToolExposure[] = ["codemode", "deferred", "hidden"];
    for (const exposure of exposures) {
      expect(isDeclarableTool({ exposure })).toBe(false);
    }
  });

  it("keeps catalog order and drops non-declarable tools", () => {
    const names = declarableToolNames([
      { name: "read" },
      { name: "mcp__docs__search", exposure: "deferred" },
      { name: "mcp__gh__get", exposure: "direct" },
      { name: "mcp__gh__delete", exposure: "hidden" },
      { name: "mcp__jira__list", exposure: "deferred" },
    ]);

    expect(names).toEqual(["read", "mcp__gh__get"]);
  });

  it("still expands prefix patterns for the tools that survive", () => {
    const all = ["mcp__docs__search", "mcp__docs__read", "mcp__gh__get"];
    const declarable = new Set(
      declarableToolNames([
        { name: "mcp__docs__search", exposure: "deferred" },
        { name: "mcp__docs__read", exposure: "deferred" },
        { name: "mcp__gh__get", exposure: "direct" },
      ]),
    );

    expect(expandToolPatterns(["mcp__*"], all).filter((name) => declarable.has(name))).toEqual(["mcp__gh__get"]);
  });
});

describe("tool-selection: active tool merge", () => {
  const tools = [
    { name: "bash", exposure: "model-only" as const },
    { name: "read", exposure: "direct" as const },
    { name: "secret", exposure: "hidden" as const },
    { name: "lazy_worker", exposure: "codemode" as const },
    { name: "mcp__notes__create", exposure: "deferred" as const },
  ];

  it("keeps only the codemode and deferred exposures as retainable", () => {
    expect(isRetainableTool({})).toBe(false);
    expect(isRetainableTool({ exposure: "direct" })).toBe(false);
    expect(isRetainableTool({ exposure: "model-only" })).toBe(false);
    expect(isRetainableTool({ exposure: "hidden" })).toBe(false);
    expect(isRetainableTool({ exposure: "deferred" })).toBe(true);
    expect(isRetainableTool({ exposure: "codemode" })).toBe(true);
  });

  it("recalculates the selected declarable tools and keeps active on-demand tools", () => {
    expect(mergeActiveToolNames(["read"], tools, ["bash", "secret", "mcp__notes__create", "lazy_worker"])).toEqual([
      "read",
      "mcp__notes__create",
      "lazy_worker",
    ]);
  });

  it("keeps the old result when no on-demand tool is active", () => {
    expect(mergeActiveToolNames("all", tools, ["bash"])).toEqual(["bash", "read"]);
    expect(mergeActiveToolNames(["read"], tools, ["bash"])).toEqual(["read"]);
    expect(mergeActiveToolNames([], tools, ["bash"])).toEqual([]);
    expect(mergeActiveToolNames(["read", "b*"], tools, [])).toEqual(["read", "bash"]);
  });

  it("does not retain hidden or non-active on-demand tools", () => {
    expect(mergeActiveToolNames("all", tools, ["secret", "mcp__notes__create"])).toEqual([
      "bash",
      "read",
      "mcp__notes__create",
    ]);
  });
});

describe("tool-selection: selection summary", () => {
  const rowsOf = (tools: Array<{ name: string; description?: string | null }>) =>
    buildToolChecklistRows(tools, (count) => `${count} tools`);

  it("counts selected names that are missing from the catalog", () => {
    const rows = rowsOf([{ name: "read" }, { name: "bash" }]);
    const summary = summarizeToolSelection(
      ["read", "web_search"],
      ["read", "bash"],
      rows,
      new Set(["read", "web_search"]),
    );

    expect(summary).toEqual({ selected: 2, total: 3, unlisted: ["web_search"] });
  });

  it("keeps the fraction coherent when nothing is selected", () => {
    const rows = rowsOf([{ name: "read" }, { name: "bash" }]);
    const summary = summarizeToolSelection([], ["read", "bash"], rows, new Set());

    expect(summary).toEqual({ selected: 0, total: 2, unlisted: [] });
  });

  it("does not double-count unlisted names repeated in the selection", () => {
    const rows = rowsOf([{ name: "read" }]);
    const summary = summarizeToolSelection(["legacy_tool", "legacy_tool"], ["read"], rows, new Set(["legacy_tool"]));

    expect(summary).toEqual({ selected: 1, total: 2, unlisted: ["legacy_tool"] });
  });
});
