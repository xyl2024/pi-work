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
  activeToolNames(): string[];
}

export function createFakeAgentSession(
  options: { sessionId?: string; contextUsage?: ContextUsage } = {},
): FakeAgentSession {
  const listeners = new Set<(event: unknown) => void>();
  const prompts: string[] = [];
  let activeTools: string[] = FAKE_TOOLS.map((tool) => tool.name);
  let contextUsage = options.contextUsage;

  const sessionManager = {
    getSessionName: () => null,
    getTree: () => [],
    getLeafId: () => null,
    appendCustomEntry: () => undefined,
    appendSessionInfo: () => undefined,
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
    },
    abort: async () => {},
    setModel: async () => {},
    navigateTree: async () => ({ cancelled: false }),
    setThinkingLevel: () => {},
    steer: async () => "queued",
    followUp: async () => "queued",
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
    activeToolNames: () => [...activeTools],
  };
}
