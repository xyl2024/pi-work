import { describe, expect, it } from "vitest";
import {
  buildToolChecklistRows,
  declarableToolNames,
  expandToolPatterns,
  expandToolSelection,
  isDeclarableTool,
  summarizeToolSelection,
  toggleSelectionEntry,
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

  it("keeps codemode declarable and expands it through all, wildcards and checklist toggles", () => {
    const all = ["read", "codemode"];
    const tools = [
      { name: "read", exposure: "model-only" as const },
      { name: "codemode", exposure: "model-only" as const },
    ];

    expect(declarableToolNames(tools)).toEqual(all);
    expect(expandToolPatterns(["code*"], all)).toEqual(["codemode"]);
    expect(expandToolSelection("all", all)).toBe("all");
    expect(expandToolSelection(["codemode"], all)).toEqual(["codemode"]);
    expect(toggleSelectionEntry(["read"], "codemode", true, all)).toEqual(["read", "codemode"]);
    expect(toggleSelectionEntry(["read", "codemode"], "codemode", false, all)).toEqual(["read"]);
  });

  it("expands tool_search through all, wildcards and checklist toggles", () => {
    const all = ["read", "tool_search"];
    expect(expandToolPatterns(["tool_*"], all)).toEqual(["tool_search"]);
    expect(expandToolSelection(["tool_search"], all)).toEqual(["tool_search"]);
    expect(toggleSelectionEntry(["read"], "tool_search", true, all)).toEqual(["read", "tool_search"]);
    expect(toggleSelectionEntry(["read", "tool_search"], "tool_search", false, all)).toEqual(["read"]);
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
