import type { AgentSessionLike, ContextUsage, ToolInfo } from "@/lib/server/pi-types";
import type { SessionEvent } from "@/lib/shared/session-events";

export const FAKE_TOOLS: ToolInfo[] = [
  { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
  { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
];

export interface FakeAgentSession {
  inner: AgentSessionLike;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
  prompts(): string[];
  actions(): string[];
  activeToolNames(): string[];
}

export function createFakeAgentSession(
  options: { sessionId?: string; contextUsage?: ContextUsage } = {},
): FakeAgentSession {
  const listeners = new Set<(event: unknown) => void>();
  const prompts: string[] = [];
  const actions: string[] = [];
  let activeTools: string[] = FAKE_TOOLS.map((tool) => tool.name);
  let contextUsage = options.contextUsage;

  const sessionManager = {
    getSessionName: () => null,
    getTree: () => [],
    getLeafId: () => null,
    appendCustomEntry: (customType: string) => {
      actions.push(`custom_entry:${customType}`);
    },
    appendSessionInfo: (name: string) => {
      actions.push(`session_info:${name}`);
    },
  };

  const inner = {
    sessionId: options.sessionId ?? "session-1",
    sessionFile: "/tmp/pi-work-contract/session-1.jsonl",
    isStreaming: false,
    isCompacting: false,
    systemPrompt: "system prompt",
    model: { id: "model-1", provider: "provider-1" },
    modelRuntime: { getModel: () => undefined, getModels: () => [] },
    sessionManager,
    settingsManager: {},
    agent: { state: { messages: [], tools: [], thinkingLevel: "off" } },
    subscribe: (listener: (event: unknown) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    prompt: async (text: string) => {
      prompts.push(text);
      actions.push(`prompt:${text}`);
    },
    abort: async () => {
      actions.push("abort");
    },
    setModel: async () => {},
    navigateTree: async () => ({ cancelled: false }),
    setThinkingLevel: () => {},
    steer: async (text: string) => {
      actions.push(`steer:${text}`);
      return "queued";
    },
    followUp: async (text: string) => {
      actions.push(`follow_up:${text}`);
      return "queued";
    },
    getAllTools: () => FAKE_TOOLS,
    getActiveToolNames: () => activeTools,
    setActiveToolsByName: (names: string[]) => {
      activeTools = names;
    },
    bindExtensions: async () => {},
    getContextUsage: () => contextUsage,
    compact: async () => ({
      summary: "summary",
      firstKeptEntryId: "entry-1",
      tokensBefore: 10,
      estimatedTokensAfter: 5,
    }),
  } as unknown as AgentSessionLike;

  return {
    inner,
    push: (event) => {
      for (const listener of [...listeners]) listener(event);
    },
    setContextUsage: (usage) => {
      contextUsage = usage;
    },
    prompts: () => [...prompts],
    actions: () => [...actions],
    activeToolNames: () => [...activeTools],
  };
}
