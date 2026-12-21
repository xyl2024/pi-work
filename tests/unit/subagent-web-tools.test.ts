import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import { parseSubagentConfigSnapshot, subagentChildSessionStartOptions } from "@/lib/server/subagent-restore";
import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from "@/lib/shared/web-tools";

function fakeSession(
  allTools: Array<{ name: string; exposure?: string }>,
  source: "user" | "subagent",
  activeToolNames: string[] = [],
  allowedToolNames?: readonly string[],
) {
  let active: string[] = [...activeToolNames];
  const inner = {
    sessionId: "web-tools-session",
    sessionFile: "",
    isStreaming: false,
    isCompacting: false,
    systemPrompt: "",
    model: undefined,
    agent: { state: { messages: [], tools: [] } },
    sessionManager: { getSessionName: () => null },
    getContextUsage: () => undefined,
    getAllTools: () => allTools,
    getActiveToolNames: () => [...active],
    setActiveToolsByName: (names: string[]) => {
      active = [...names];
    },
    navigateTree: async () => {
      active = allTools.map((tool) => tool.name);
      return { cancelled: false };
    },
  } as unknown as AgentSessionLike;
  return {
    wrapper: new AgentSessionWrapper(inner, source, null, undefined, {
      ...(allowedToolNames ? { allowedToolNames } : {}),
    }),
    active: () => active,
  };
}

const WEB_TOOLS = [
  { name: WEB_SEARCH_TOOL_NAME, exposure: "deferred" },
  { name: WEB_FETCH_TOOL_NAME, exposure: "deferred" },
];

describe("deferred web tools", () => {
  it("does not activate web tools through the session selection", async () => {
    const { wrapper, active } = fakeSession([{ name: "read" }, ...WEB_TOOLS], "user");

    wrapper.setToolSelection(["read", WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME]);
    wrapper.applyActiveTools();

    expect(active()).toEqual(["read"]);
  });

  it("keeps a web tool that was loaded by tool_search across selection recalculations", () => {
    const { wrapper, active } = fakeSession([{ name: "read" }, ...WEB_TOOLS], "user", ["read", WEB_SEARCH_TOOL_NAME]);

    wrapper.setToolSelection(["read"]);
    wrapper.applyActiveTools();

    expect(active()).toEqual(["read", WEB_SEARCH_TOOL_NAME]);
  });

  it("keeps legacy on-demand profile tools in the child allowlist without declaring them", () => {
    const snapshot = parseSubagentConfigSnapshot(
      JSON.stringify({
        subagentName: "implementer",
        cwd: "/tmp/project",
        model: { provider: "provider", modelId: "model" },
        thinkingLevel: "off",
        permissionMode: "auto_deny",
        tools: [WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME, "read", "subagent"],
        systemPrompt: { kind: "override", text: "You search the web." },
        timeoutMs: 60_000,
      }),
    );

    expect(snapshot).not.toBeNull();
    if (!snapshot) return;
    expect(snapshot.tools).toEqual([WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME, "read"]);

    const options = subagentChildSessionStartOptions(snapshot, "parent-session");

    expect(options.allowedToolNames).toEqual([WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME, "read"]);
    expect(options.allowedToolNames).not.toContain("tool_search");
    expect(options.systemPromptOverride).toBe("You search the web.");

    const { wrapper, active } = fakeSession(
      [{ name: "read" }, { name: "edit" }, ...WEB_TOOLS],
      "subagent",
      [],
      options.allowedToolNames,
    );
    wrapper.setToolSelection("all");
    wrapper.applyActiveTools();

    expect(active()).toEqual(["read"]);
  });

  it("declares exactly the profile's always-on tools and drops a loaded tool outside the allowlist", () => {
    const { wrapper, active } = fakeSession(
      [{ name: "read" }, { name: "edit" }, ...WEB_TOOLS],
      "subagent",
      ["read", WEB_SEARCH_TOOL_NAME],
      ["read", "edit"],
    );

    wrapper.setToolSelection(["read", "edit"]);
    wrapper.applyActiveTools();

    expect(active()).toEqual(["read", "edit"]);
  });
});
