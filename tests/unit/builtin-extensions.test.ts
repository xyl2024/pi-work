import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  builtinExtensionFactories,
  builtinExtensionToolDefinitions,
  type RegisteredToolDefinition,
} from "@/lib/server/builtin-extensions";
import { PI_WORK_UI_TOOL_GUIDELINES, PI_WORK_UI_TOOL_NAME } from "@/lib/shared/pi-work-ui-tool-types";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import type { ToolInfo } from "@/lib/shared/types";
import { WEB_SEARCH_PROMPT_GUIDELINES, WEB_SEARCH_TOOL_NAME } from "@/lib/shared/web-tools";

function fakeExtensionApi(tools: ToolInfo[], initialActive: string[]) {
  let active = [...initialActive];
  const registered = new Map<string, RegisteredToolDefinition>();
  const noop = () => {};
  const unsubscribe = () => noop;
  const api = {
    registerTool: (tool: RegisteredToolDefinition) => {
      registered.set(tool.name, tool);
    },
    on: unsubscribe,
    registerCommand: noop,
    registerShortcut: noop,
    registerFlag: noop,
    getFlag: () => undefined,
    registerMessageRenderer: noop,
    registerMarkdownTransformer: noop,
    registerEntryRenderer: noop,
    registerToolRenderer: noop,
    sendMessage: noop,
    sendUserMessage: noop,
    appendEntry: noop,
    appendUsage: noop,
    setSessionName: noop,
    getSessionName: () => undefined,
    setLabel: noop,
    getActiveTools: () => [...active],
    getAllTools: () => tools,
    getSettings: () => ({ codemode: {} }),
    setActiveTools: (names: string[]) => {
      active = [...names];
    },
    getCommands: () => [],
    setModel: async () => false,
    getThinkingLevel: () => "off",
    setThinkingLevel: noop,
    registerProvider: noop,
    unregisterProvider: noop,
    registerMcpServer: noop,
    unregisterMcpServer: noop,
    getMcpServers: () => [],
    registerVirtualModel: noop,
    unregisterVirtualModel: noop,
    events: { on: unsubscribe, off: noop, emit: noop },
  } as unknown as ExtensionAPI;
  return { api, registered, active: () => [...active] };
}

const WEB_SEARCH_TOOL: ToolInfo = {
  name: WEB_SEARCH_TOOL_NAME,
  description:
    "`web_search`: Search the web through the DeepSeek Search API. Returns titles and confidence fields. Search terms: web search.",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "Search query" } },
    required: ["query"],
  },
  exposure: "deferred",
};

function toolSearchHarness(tools: ToolInfo[], active: string[], visualReplies?: boolean) {
  const fake = fakeExtensionApi(tools, active);
  const factories = builtinExtensionFactories(
    visualReplies === undefined ? {} : { toolSearchGuidance: { visualReplies } },
  );
  for (const factory of factories) factory(fake.api);
  const tool = fake.registered.get("tool_search");
  if (!tool) throw new Error("tool_search was not registered");
  const execute = tool.execute as (
    toolCallId: string,
    params: { query: string; limit?: number },
  ) => Promise<{ content: { type: string; text?: string }[]; details?: { loaded?: unknown } }>;
  return {
    run: (params: { query: string; limit?: number }) => execute("call-1", params),
    active: fake.active,
    tool,
  };
}

describe("builtin extension factories", () => {
  it("registers codemode and tool_search as inactive model-only tools", () => {
    expect(builtinExtensionFactories().length).toBeGreaterThanOrEqual(2);

    const registered = builtinExtensionToolDefinitions();
    const codemode = registered.find((tool) => tool.name === "codemode");
    const toolSearch = registered.find((tool) => tool.name === "tool_search");

    expect(codemode).toBeDefined();
    expect(codemode).toMatchObject({
      description: expect.stringContaining("Run JavaScript that calls other tools"),
      exposure: "model-only",
      defaultActive: false,
      parameters: {
        type: "object",
        required: ["code", "description"],
        properties: {
          code: { type: "string" },
          description: { type: "string", description: expect.stringContaining("active voice, 5-10 words") },
        },
      },
      constrainedSampling: { type: "json_schema", strict: "prefer" },
    });

    expect(toolSearch).toBeDefined();
    expect(toolSearch).toMatchObject({
      description: expect.stringContaining("Searches over deferred tool metadata"),
      exposure: "model-only",
      defaultActive: false,
      parameters: {
        type: "object",
        required: ["query"],
        properties: { query: { type: "string" }, limit: { type: "number" } },
      },
    });
  });

  it("appends the description, full schema and prompt entry of every loaded tool to the result", async () => {
    const harness = toolSearchHarness([WEB_SEARCH_TOOL], ["tool_search", "read"]);
    const result = await harness.run({ query: "web search" });
    const text = result.content[0]?.text ?? "";

    expect(result.details).toEqual({ loaded: [WEB_SEARCH_TOOL_NAME] });
    expect(text).toContain("Loaded 1 tool. They are available from your next call:");
    expect(text).toContain("- web_search: `web_search`: Search the web through the DeepSeek Search API.");
    expect(text).toContain("## web_search\n\n`web_search`: Search the web through the DeepSeek Search API.");
    expect(text).toContain('"description": "Search query"');
    expect(text).toContain("### Tool guidance");
    expect(text).toContain("Search the web and return titled, sourced results with confidence fields.");
    expect(text).toContain(`- ${WEB_SEARCH_PROMPT_GUIDELINES[0]}`);
    expect(harness.active()).toEqual(["tool_search", "read", WEB_SEARCH_TOOL_NAME]);
  });

  it("keeps the appended guidance untranslated because tool results skip the prompt translation path", async () => {
    const guideline = WEB_SEARCH_PROMPT_GUIDELINES[0];
    const translated = translateSystemPrompt(guideline, "zh");
    expect(translated).not.toBe(guideline);

    const harness = toolSearchHarness([WEB_SEARCH_TOOL], ["tool_search"]);
    const text = (await harness.run({ query: "web search" })).content[0]?.text ?? "";

    expect(text).toContain(`- ${guideline}`);
    expect(text).not.toContain(translated);
  });

  it("keeps the no-match and limit behavior and the details shape unchanged", async () => {
    const fetchTool: ToolInfo = {
      name: "web_fetch",
      description: "`web_fetch`: Fetch a web page and return its Markdown content.",
      parameters: { type: "object", properties: { url: { type: "string" } } },
      exposure: "deferred",
    };
    const harness = toolSearchHarness([WEB_SEARCH_TOOL, fetchTool], ["tool_search"]);

    const none = await harness.run({ query: "zzzz-unrelated" });
    expect(none.content[0]?.text).toBe("No matching tools found.");
    expect(none.details).toEqual({ loaded: [] });
    expect(harness.active()).toEqual(["tool_search"]);

    const limitedHarness = toolSearchHarness([WEB_SEARCH_TOOL, fetchTool], ["tool_search"]);
    const limited = await limitedHarness.run({ query: "web", limit: 1 });
    const limitedNames = limited.details?.loaded as string[];
    expect(limitedNames).toHaveLength(1);
    expect([WEB_SEARCH_TOOL_NAME, "web_fetch"]).toContain(limitedNames[0]);
    expect(limited.content[0]?.text).toContain("Loaded 1 tool.");
    expect(limitedHarness.active()).toEqual(["tool_search", limitedNames[0]]);

    const multiHarness = toolSearchHarness([WEB_SEARCH_TOOL, fetchTool], ["tool_search"]);
    const both = await multiHarness.run({ query: "web" });
    const bothNames = [...((both.details?.loaded as string[]) ?? [])].sort();
    expect(bothNames).toEqual([WEB_SEARCH_TOOL_NAME, "web_fetch"].sort());
    expect(both.content[0]?.text).toContain("Loaded 2 tools.");
    expect(both.content[0]?.text).toContain("## web_search");
    expect(both.content[0]?.text).toContain("## web_fetch");
    expect(multiHarness.active().sort()).toEqual(["tool_search", WEB_SEARCH_TOOL_NAME, "web_fetch"].sort());

    const unknownTool: ToolInfo = {
      name: "mcp__notes__create",
      description: "Create a note in the notes store.",
      parameters: { type: "object", properties: { title: { type: "string" } } },
      exposure: "deferred",
    };
    const unknownHarness = toolSearchHarness([unknownTool], ["tool_search"]);
    const created = await unknownHarness.run({ query: "create note" });
    expect(created.details).toEqual({ loaded: ["mcp__notes__create"] });
    expect(created.content[0]?.text).toContain("## mcp__notes__create");
    expect(created.content[0]?.text).toContain("Create a note in the notes store.");
    expect(created.content[0]?.text).toContain('"title"');
    expect(created.content[0]?.text).not.toContain("### Tool guidance");
  });

  it("attaches the visual reply card guidelines only when the switch is on", async () => {
    const uiTool: ToolInfo = {
      name: PI_WORK_UI_TOOL_NAME,
      description: "Draw a card or a chart in the conversation.",
      parameters: { type: "object", properties: { action: { type: "string" } } },
      exposure: "deferred",
    };

    const on = toolSearchHarness([uiTool], ["tool_search"], true);
    const withGuidance = (await on.run({ query: "draw a card" })).content[0]?.text ?? "";
    for (const guideline of PI_WORK_UI_TOOL_GUIDELINES) {
      expect(withGuidance).toContain(`- ${guideline}`);
    }

    const off = toolSearchHarness([uiTool], ["tool_search"], false);
    const withoutGuidance = (await off.run({ query: "draw a card" })).content[0]?.text ?? "";
    expect(withoutGuidance).toContain("Draw a card or a chart in the conversation");
    expect(withoutGuidance).toContain("Call pi_work_ui list once at the start of the session before the first card");
    for (const guideline of PI_WORK_UI_TOOL_GUIDELINES) {
      expect(withoutGuidance).not.toContain(guideline);
    }

    const byDefault = toolSearchHarness([uiTool], ["tool_search"]);
    const defaultText = (await byDefault.run({ query: "draw a card" })).content[0]?.text ?? "";
    for (const guideline of PI_WORK_UI_TOOL_GUIDELINES) {
      expect(defaultText).not.toContain(guideline);
    }
  });

  it("keeps the codemode worker resolvable inside the external pi package layout", () => {
    const worker = join(getPackageDir(), "dist", "extensions", "codemode", "worker.js");
    expect(existsSync(worker)).toBe(true);
  });

  it("hides loaded deferred and codemode declarations from requests so the tools array stays stable", () => {
    const harness = toolSearchHarness([WEB_SEARCH_TOOL], ["tool_search", "read", WEB_SEARCH_TOOL_NAME]);
    const exposures = new Map<string, string>([
      ["tool_search", "model-only"],
      ["read", "direct"],
      [WEB_SEARCH_TOOL_NAME, "deferred"],
      ["mcp__notes__create", "codemode"],
      ["pi_work_ui", "deferred"],
    ]);
    const loadout = {
      declared: [...exposures.keys()].map((name) => ({ name })),
      callable: [],
      registered: [],
      getExposure: (name: string) => exposures.get(name) ?? "direct",
      getNamespace: () => undefined,
      getPromptGuidelines: () => [],
    };

    const changes = harness.tool.prepareLoadout?.(loadout as never);

    expect(changes).toEqual({ hiddenDeclarations: [WEB_SEARCH_TOOL_NAME, "mcp__notes__create", "pi_work_ui"] });
    expect(
      harness.tool.prepareLoadout?.({ ...loadout, declared: [{ name: "tool_search" }, { name: "read" }] } as never),
    ).toBeUndefined();
  });
});
