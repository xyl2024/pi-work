import type { AgentSessionLike, ContextUsage, ToolInfo } from "@/lib/server/pi-types";
import type { SessionEvent } from "@/lib/shared/session-events";

export const FAKE_TOOLS: ToolInfo[] = [
  { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
  { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
];

export const FAKE_MODELS = [
  { id: "model-1", provider: "provider-1" },
  { id: "model-2", provider: "provider-2" },
];

export interface FakeCustomEntry {
  type: "custom";
  customType: string;
  data?: unknown;
}

export interface FakeAgentSession {
  inner: AgentSessionLike;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
  prompts(): string[];
  failPrompts(message: string | undefined): void;
  actions(): string[];
  activeToolNames(): string[];
  pendingToolNames(): string[];
  systemPromptRebuilds(): number;
  customEntries(): FakeCustomEntry[];
  beginTurn(): void;
}

export function createFakeAgentSession(
  options: {
    sessionId?: string;
    contextUsage?: ContextUsage;
    rejectPrompts?: string;
    tools?: ToolInfo[];
    activeToolNames?: string[];
    pendingToolNames?: string[];
    restoredToolNames?: string[];
  } = {},
): FakeAgentSession {
  const listeners = new Set<(event: unknown) => void>();
  const prompts: string[] = [];
  const actions: string[] = [];
  const tools = options.tools ?? FAKE_TOOLS;
  let systemPromptRebuilds = 0;
  let activeTools: string[] = options.activeToolNames ?? tools.map((tool) => tool.name);
  let pendingTools = new Set(options.pendingToolNames ?? []);
  const restoredTools = new Set(options.restoredToolNames ?? []);
  let contextUsage = options.contextUsage;
  let model: { id: string; provider: string } = FAKE_MODELS[0];
  let promptFailure = options.rejectPrompts;
  let autoRetryEnabled = true;
  let streaming = false;

  const customEntries: FakeCustomEntry[] = [];

  const sessionManager = {
    getSessionName: () => null,
    getTree: () => [],
    getLeafId: () => null,
    getEntries: () => customEntries,
    appendCustomEntry: (customType: string, data?: unknown) => {
      customEntries.push({ type: "custom", customType, data });
      actions.push(`custom_entry:${customType}`);
      return `custom-entry-${customEntries.length}`;
    },
    appendSessionInfo: (name: string) => {
      actions.push(`session_info:${name}`);
    },
  };

  const inner = {
    get _pendingToolNames() {
      return pendingTools;
    },
    set _pendingToolNames(next: Set<string>) {
      pendingTools = next;
    },
    sessionId: options.sessionId ?? "session-1",
    sessionFile: "/tmp/pi-work-contract/session-1.jsonl",
    get isStreaming() {
      return streaming;
    },
    isCompacting: false,
    systemPrompt: "system prompt",
    get model() {
      return model;
    },
    modelRuntime: {
      getModel: (provider: string, modelId: string) =>
        FAKE_MODELS.find((candidate) => candidate.provider === provider && candidate.id === modelId),
      getModels: () => FAKE_MODELS,
    },
    sessionManager,
    settingsManager: {},
    agent: { state: { messages: [], tools: [], thinkingLevel: "off" } },
    subscribe: (listener: (event: unknown) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    prompt: async (text: string, promptOptions?: { preflightResult?: (disposition: string) => void }) => {
      if (promptFailure !== undefined) {
        actions.push(`prompt_rejected:${text}`);
        throw new Error(promptFailure);
      }
      prompts.push(text);
      actions.push(`prompt:${text}`);
      promptOptions?.preflightResult?.("started");
    },
    abort: async () => {
      actions.push("abort");
      streaming = false;
    },
    setModel: async (next: { id: string; provider: string }) => {
      model = next;
      actions.push(`set_model:${next.provider}/${next.id}`);
    },
    navigateTree: async (targetId: string, options?: { summarize?: boolean }) => {
      actions.push(`navigate_tree:${targetId}${options?.summarize ? ":summary" : ""}`);
      return { cancelled: false };
    },
    setThinkingLevel: (level: string) => {
      if (inner.agent.state) inner.agent.state.thinkingLevel = level;
      actions.push(`set_thinking_level:${level}`);
    },
    get autoRetryEnabled() {
      return autoRetryEnabled;
    },
    setAutoRetryEnabled: (enabled: boolean) => {
      autoRetryEnabled = enabled;
      actions.push(`set_auto_retry:${enabled}`);
    },
    steer: async (text: string) => {
      actions.push(`steer:${text}`);
      return "queued";
    },
    followUp: async (text: string) => {
      actions.push(`follow_up:${text}`);
      return "queued";
    },
    getAllTools: () => tools,
    getActiveToolNames: () => activeTools,
    setActiveToolsByName: (names: string[]) => {
      const previous = activeTools;
      activeTools = names;
      const next = new Set(names);
      if (previous.some((name) => !next.has(name) && restoredTools.has(name))) pendingTools = new Set();
      for (const tool of tools) {
        if (next.has(tool.name)) pendingTools.delete(tool.name);
      }
      systemPromptRebuilds += 1;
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
    failPrompts: (message) => {
      promptFailure = message;
    },
    actions: () => [...actions],
    activeToolNames: () => [...activeTools],
    pendingToolNames: () => [...pendingTools],
    systemPromptRebuilds: () => systemPromptRebuilds,
    customEntries: () => [...customEntries],
    beginTurn: () => {
      streaming = true;
    },
  };
}
