import { describe, expect, it } from "vitest";
import {
  ALWAYS_ON_TOOL_NAMES,
  buildToolChecklistRows,
  declarableToolNames,
  expandToolPatterns,
  isAlwaysOnToolName,
  isDeclarableTool,
  isRetainableTool,
  mergeActiveToolNames,
  rewriteExtensionToolExposures,
  summarizeToolSelection,
} from "@/lib/shared/tool-selection";
import type { ToolExposure } from "@/lib/shared/types";

describe("tool-selection: always-on tool list", () => {
  it("names the always-on tools in one place", () => {
    expect([...ALWAYS_ON_TOOL_NAMES]).toEqual([
      "bash",
      "powershell",
      "wait_command",
      "read",
      "write",
      "edit",
      "subagent",
      "tool_search",
      "codemode",
      "ask_user_questions",
    ]);
    expect(isAlwaysOnToolName("read")).toBe(true);
    expect(isAlwaysOnToolName("ask_user_questions")).toBe(true);
    expect(isAlwaysOnToolName("web_search")).toBe(false);
    expect(isAlwaysOnToolName("pi_work_ui")).toBe(false);
  });
});

describe("tool-selection: declarable tools", () => {
  it("declares always-on tools whatever their declarable exposure is", () => {
    expect(isDeclarableTool({ name: "bash" })).toBe(true);
    expect(isDeclarableTool({ name: "bash", exposure: "direct" })).toBe(true);
    expect(isDeclarableTool({ name: "codemode", exposure: "model-only" })).toBe(true);
    expect(isDeclarableTool({ name: "tool_search", exposure: "model-only" })).toBe(true);
  });

  it("never declares tools outside the always-on list, even when they are direct", () => {
    expect(isDeclarableTool({ name: "web_search", exposure: "deferred" })).toBe(false);
    expect(isDeclarableTool({ name: "mcp__gh__get", exposure: "direct" })).toBe(false);
    expect(isDeclarableTool({ name: "pi_work_ui" })).toBe(false);
  });

  it("drops hidden tools even when their name is on the list", () => {
    const exposures: ToolExposure[] = ["hidden"];
    for (const exposure of exposures) {
      expect(isDeclarableTool({ name: "read", exposure })).toBe(false);
    }
  });

  it("keeps catalog order and drops non-declarable tools", () => {
    const names = declarableToolNames([
      { name: "read" },
      { name: "mcp__docs__search", exposure: "deferred" },
      { name: "mcp__gh__get", exposure: "direct" },
      { name: "bash", exposure: "hidden" },
      { name: "tool_search", exposure: "model-only" },
    ]);

    expect(names).toEqual(["read", "tool_search"]);
  });

  it("still expands prefix patterns for the tools that survive", () => {
    const all = ["read", "bash", "mcp__docs__search"];
    const declarable = new Set(
      declarableToolNames([
        { name: "read" },
        { name: "bash", exposure: "hidden" },
        { name: "mcp__docs__search", exposure: "deferred" },
      ]),
    );

    expect(expandToolPatterns(["read*"], all).filter((name) => declarable.has(name))).toEqual(["read"]);
  });
});

describe("tool-selection: active tool merge", () => {
  const tools = [
    { name: "bash", exposure: "model-only" as const },
    { name: "read", exposure: "direct" as const },
    { name: "secret", exposure: "hidden" as const },
    { name: "lazy_worker", exposure: "codemode" as const },
    { name: "mcp__notes__create", exposure: "deferred" as const },
    { name: "mcp__gh__get", exposure: "direct" as const },
  ];

  it("keeps only the codemode and deferred exposures as retainable", () => {
    expect(isRetainableTool({})).toBe(false);
    expect(isRetainableTool({ exposure: "direct" })).toBe(false);
    expect(isRetainableTool({ exposure: "model-only" })).toBe(false);
    expect(isRetainableTool({ exposure: "hidden" })).toBe(false);
    expect(isRetainableTool({ exposure: "deferred" })).toBe(true);
    expect(isRetainableTool({ exposure: "codemode" })).toBe(true);
  });

  it("recalculates the selected always-on tools and keeps active on-demand tools", () => {
    expect(mergeActiveToolNames(["read"], tools, ["bash", "secret", "mcp__notes__create", "lazy_worker"])).toEqual([
      "read",
      "mcp__notes__create",
      "lazy_worker",
    ]);
  });

  it("declares the whole always-on list under all and never an outside direct tool", () => {
    expect(mergeActiveToolNames("all", tools, ["bash"])).toEqual(["bash", "read"]);
  });

  it("narrows an execution config selection to the always-on list", () => {
    expect(mergeActiveToolNames(["read", "mcp__gh__get", "mcp__notes__create"], tools, [])).toEqual(["read"]);
  });

  it("does not retain hidden or non-active on-demand tools", () => {
    expect(mergeActiveToolNames("all", tools, ["secret", "mcp__notes__create"])).toEqual([
      "bash",
      "read",
      "mcp__notes__create",
    ]);
  });
});

describe("tool-selection: extension exposure rewrite", () => {
  function extensionResult() {
    return {
      errors: [],
      runtime: { marker: true },
      extensions: [
        {
          path: "/ext/a.js",
          tools: new Map([
            ["read", { sourceInfo: "read-source", definition: { name: "read" } }],
            ["web_search", { sourceInfo: "web-source", definition: { name: "web_search", exposure: "direct" } }],
            ["notes", { sourceInfo: "notes-source", definition: { name: "notes", exposure: "deferred" } }],
            ["secret", { sourceInfo: "secret-source", definition: { name: "secret", exposure: "hidden" } }],
            ["lazy", { sourceInfo: "lazy-source", definition: { name: "lazy", exposure: "codemode" } }],
          ]),
        },
      ],
    };
  }

  it("rewrites non-always-on extension tools to deferred and leaves hidden alone", () => {
    const rewritten = rewriteExtensionToolExposures(extensionResult());
    const tools = rewritten.extensions[0].tools;

    expect(tools.get("read")?.definition).toEqual({ name: "read" });
    expect(tools.get("web_search")?.definition.exposure).toBe("deferred");
    expect(tools.get("notes")?.definition.exposure).toBe("deferred");
    expect(tools.get("secret")?.definition.exposure).toBe("hidden");
    expect(tools.get("lazy")?.definition.exposure).toBe("deferred");
  });

  it("preserves unrelated extension fields and source info", () => {
    const rewritten = rewriteExtensionToolExposures(extensionResult());

    expect(rewritten.errors).toEqual([]);
    expect(rewritten.runtime).toEqual({ marker: true });
    expect(rewritten.extensions[0].path).toBe("/ext/a.js");
    expect(rewritten.extensions[0].tools.get("read")?.sourceInfo).toBe("read-source");
    expect(rewritten.extensions[0].tools.get("web_search")?.sourceInfo).toBe("web-source");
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
