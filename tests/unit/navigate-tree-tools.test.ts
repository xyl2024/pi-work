import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import type { ToolInfo } from "@/lib/shared/types";

const SELECTED = ["read", "bash", "edit", "write", "subagent", "celebrate"];
const ALL = [...SELECTED, "ask_user_questions", "pi_work_list_recent_sessions"];

function toolList(extra: ToolInfo[] = []): ToolInfo[] {
  return [...ALL.map((name) => ({ name, description: name, parameters: {} })), ...extra];
}

function fakeSession(options: { extraTools?: ToolInfo[]; restoredActive?: string[] } = {}) {
  const tools = toolList(options.extraTools);
  let active = [...SELECTED];
  const inner = {
    sessionId: "navigate-tree-session",
    sessionFile: "",
    isStreaming: false,
    isCompacting: false,
    systemPrompt: "",
    model: undefined,
    agent: { state: { messages: [], tools: [] } },
    sessionManager: { getSessionName: () => null },
    getContextUsage: () => undefined,
    getAllTools: () => tools,
    getActiveToolNames: () => [...active],
    setActiveToolsByName: (names: string[]) => {
      active = [...names];
    },
    navigateTree: async () => {
      active = [...(options.restoredActive ?? ALL)];
      return { cancelled: false };
    },
  } as unknown as AgentSessionLike;
  return { wrapper: new AgentSessionWrapper(inner, "user", null), active: () => active };
}

describe("navigate_tree tool selection", () => {
  it("re-applies the session selection after the SDK restores tools from the branch", async () => {
    const { wrapper, active } = fakeSession();
    wrapper.setToolSelection([...SELECTED]);

    await wrapper.send({ type: "navigate_tree", targetId: "entry-1" });

    expect(active()).toEqual(SELECTED);
  });

  it("keeps an on-demand tool that the branch restored", async () => {
    const { wrapper, active } = fakeSession({
      extraTools: [
        { name: "codemode", description: "run a script", parameters: {}, exposure: "model-only" },
        { name: "tool_search_loaded", description: "loaded on demand", parameters: {}, exposure: "deferred" },
        { name: "lazy_worker", description: "runs scripts", parameters: {}, exposure: "codemode" },
      ],
      restoredActive: ["tool_search_loaded", "lazy_worker"],
    });
    wrapper.setToolSelection([...SELECTED]);

    await wrapper.send({ type: "navigate_tree", targetId: "entry-1" });

    expect(active()).toEqual([...SELECTED, "tool_search_loaded", "lazy_worker"]);
  });

  it("keeps the on-demand tools loaded on the target branch alongside a selected tool_search", async () => {
    const { wrapper, active } = fakeSession({
      extraTools: [
        { name: "tool_search", description: "search deferred tools", parameters: {}, exposure: "model-only" },
        { name: "mcp__notes__create", description: "create a note", parameters: {}, exposure: "deferred" },
      ],
      restoredActive: [...SELECTED, "tool_search", "mcp__notes__create"],
    });
    wrapper.setToolSelection([...SELECTED, "tool_search"]);

    await wrapper.send({ type: "navigate_tree", targetId: "entry-2" });

    expect(active()).toEqual([...SELECTED, "tool_search", "mcp__notes__create"]);
  });

  it("drops restored tools that are neither selected nor on-demand", async () => {
    const { wrapper, active } = fakeSession({
      extraTools: [{ name: "secret", description: "hidden", parameters: {}, exposure: "hidden" }],
      restoredActive: [...ALL, "secret"],
    });
    wrapper.setToolSelection(["read"]);

    await wrapper.send({ type: "navigate_tree", targetId: "entry-1" });

    expect(active()).toEqual(["read"]);
  });
});
