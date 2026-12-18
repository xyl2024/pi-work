import { describe, expect, it } from "vitest";
import { createToolSearchExtension, type ExtensionAPI, type ToolDefinition } from "@earendil-works/pi-coding-agent";

interface ExtensionTool {
  execute(
    toolCallId: string,
    params: { query: string; limit?: number },
  ): Promise<{ content: Array<{ type: string; text: string }>; details: { loaded: string[] } }>;
}

const TOOLS = [
  { name: "read", description: "Read a file", parameters: { type: "object" }, exposure: "model-only" },
  {
    name: "mcp__notes__create",
    description: "Create a note in the notes store",
    parameters: { type: "object", properties: { text: { type: "string" } } },
    exposure: "deferred",
  },
  {
    name: "lazy_docs",
    description: "Look up documentation pages",
    parameters: { type: "object" },
    exposure: "codemode",
  },
];

function toolSearchTool() {
  let registered: ToolDefinition | undefined;
  let active = ["read"];
  const api = {
    registerTool: (tool: ToolDefinition) => {
      registered = tool;
    },
    getAllTools: () => TOOLS,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active = [...names];
    },
  } as unknown as ExtensionAPI;
  createToolSearchExtension()(api);
  return { tool: registered as unknown as ExtensionTool, active: () => active };
}

describe("the built-in tool_search extension", () => {
  it("loads matching deferred tools into the active set and reports them", async () => {
    const { tool, active } = toolSearchTool();

    const result = await tool.execute("call-1", { query: "create a note", limit: 3 });

    expect(active()).toEqual(["read", "mcp__notes__create"]);
    expect(result.details).toEqual({ loaded: ["mcp__notes__create"] });
    expect(result.content[0]?.text).toContain("Loaded 1 tool.");
    expect(result.content[0]?.text).toContain("- mcp__notes__create: Create a note in the notes store");
  });

  it("loads codemode-exposure tools too", async () => {
    const { tool, active } = toolSearchTool();

    const result = await tool.execute("call-1", { query: "documentation pages" });

    expect(active()).toEqual(["read", "lazy_docs"]);
    expect(result.details).toEqual({ loaded: ["lazy_docs"] });
    expect(result.content[0]?.text).toContain("Loaded 1 tool.");
  });

  it("reports no match and leaves the active set unchanged", async () => {
    const { tool, active } = toolSearchTool();

    const result = await tool.execute("call-1", { query: "zzzz-unrelated" });

    expect(active()).toEqual(["read"]);
    expect(result.details).toEqual({ loaded: [] });
    expect(result.content[0]?.text).toBe("No matching tools found.");
  });
});
