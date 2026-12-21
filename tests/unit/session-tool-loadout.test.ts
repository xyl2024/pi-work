import { describe, expect, it } from "vitest";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import { applySessionToolSelection, restoreTranscriptToolLoadout } from "@/lib/server/session-tool-loadout";
import type { ToolInfo } from "@/lib/shared/types";

const TOOLS: ToolInfo[] = [
  { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
  { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
  { name: "tool_search", description: "search tools", parameters: {}, exposure: "model-only" },
  { name: "mcp__notes__create", description: "create a note", parameters: {}, exposure: "deferred" },
  { name: "lazy_worker", description: "run a script", parameters: {}, exposure: "codemode" },
  { name: "mcp__outside__tool", description: "outside the profile", parameters: {}, exposure: "deferred" },
];

function fakeSession(options: {
  active?: string[];
  pending?: string[];
  restored?: string[];
  restoreFromTranscript?: (session: FakeLoadoutSession) => void;
}) {
  const state = {
    active: [...(options.active ?? [])],
    pending: new Set(options.pending ?? []),
    restored: new Set(options.restored ?? []),
  };
  const session = {
    sessionId: "loadout-session",
    sessionFile: "",
    _pendingToolNames: state.pending,
    _restoredToolNames: state.restored,
    ...(options.restoreFromTranscript
      ? {
          _restoreToolsFromTranscript: () => {
            options.restoreFromTranscript?.(session);
          },
        }
      : {}),
    getAllTools: () => TOOLS,
    getActiveToolNames: () => [...state.active],
    setActiveToolsByName: (names: string[]) => {
      const previous = state.active;
      state.active = [...names];
      const next = new Set(names);
      if (previous.some((name) => !next.has(name) && state.restored.has(name))) state.pending = new Set();
      session._pendingToolNames = state.pending;
      for (const tool of TOOLS) {
        if (next.has(tool.name)) state.pending.delete(tool.name);
      }
    },
  } as unknown as FakeLoadoutSession;
  return { session, state };
}

interface FakeLoadoutSession extends AgentSessionLike {
  _pendingToolNames: Set<string>;
  _restoredToolNames: Set<string>;
  _restoreToolsFromTranscript?: () => void;
}

describe("session tool loadout", () => {
  it("keeps pending on-demand tools that the session has not registered yet", () => {
    const { session, state } = fakeSession({
      active: ["bash", "read"],
      restored: ["bash", "read"],
      pending: ["mcp__late__tool", "read"],
    });

    applySessionToolSelection(session, ["read"]);

    expect(state.active).toEqual(["read"]);
    expect([...state.pending]).toEqual(["mcp__late__tool"]);
  });

  it("restores the transcript loadout for allowlisted sessions and narrows it to the allowlist", () => {
    const { session, state } = fakeSession({
      restoreFromTranscript: (current) => {
        current.setActiveToolsByName([
          "read",
          "tool_search",
          "mcp__notes__create",
          "lazy_worker",
          "mcp__outside__tool",
        ]);
        current._pendingToolNames = new Set(["mcp__late__tool"]);
        current._restoredToolNames = new Set(["read", "tool_search", "mcp__notes__create", "lazy_worker"]);
      },
    });
    const allowed = ["read", "tool_search", "mcp__notes__create", "lazy_worker"];

    restoreTranscriptToolLoadout(session);
    applySessionToolSelection(session, allowed, { allowedToolNames: allowed });

    expect(state.active).toEqual(["read", "tool_search", "mcp__notes__create", "lazy_worker"]);
    expect([...state.pending]).toEqual(["mcp__late__tool"]);
  });

  it("declares exactly the allowlisted profile tools in a subagent child, adding no tool_search", () => {
    const { session, state } = fakeSession({ active: [] });
    const allowed = ["read", "bash"];

    applySessionToolSelection(session, allowed, { allowedToolNames: allowed });

    expect(state.active).toEqual(["read", "bash"]);
  });

  it("skips transcript restoration when the session has no restore entry", () => {
    const { session, state } = fakeSession({ active: ["read"] });

    expect(() => restoreTranscriptToolLoadout(session)).not.toThrow();
    applySessionToolSelection(session, ["read"], { allowedToolNames: ["read"] });
    expect(state.active).toEqual(["read"]);
  });
});
