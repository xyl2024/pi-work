import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import {
  createAssistantMessageEventStream,
  getCurrentSystemMessage,
  getCurrentTools,
  getSystemMessageText,
  type AssistantMessage,
  type AssistantMessageEvent,
  type AssistantMessageEventStream,
} from "@earendil-works/pi-ai";
import {
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  createAgentSession,
  type AgentSession,
  type ExtensionFactory,
  type ModelRuntime,
} from "@earendil-works/pi-coding-agent";
import { builtinExtensionFactories } from "@/lib/server/builtin-extensions";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";

const SYSTEM_PROMPT = "test system prompt";
const MODEL = {
  provider: "test-provider",
  id: "test-model",
  api: "test-api",
  contextWindow: 32_000,
  maxTokens: 4_096,
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
} as const;

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "pi-work-tool-search-cache-"));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const DEFERRED_TOOL: ExtensionFactory = (pi) => {
  pi.registerTool({
    name: "web_search",
    label: "web_search",
    description: "Search the web through the test backend.",
    parameters: Type.Object({ query: Type.String() }),
    exposure: "deferred",
    async execute() {
      return { content: [{ type: "text", text: "search result" }], details: undefined };
    },
  });
};

const PROJECTION: ExtensionFactory = (pi) => {
  pi.on("context_with_system", (event) => ({
    messages: projectSystemPromptMessages(event.messages, SYSTEM_PROMPT),
  }));
};

function assistantMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    usage: {
      input: 10,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 15,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 1_700_000_000_000,
    ...overrides,
  } as AssistantMessage;
}

function systemTextOf(messages: readonly unknown[]): string {
  const head = getCurrentSystemMessage(messages as never);
  return head ? getSystemMessageText(head) : "";
}

interface CapturedRequest {
  declaredTools: string[];
  systemPrompt: string;
  messages: unknown[];
}

function scriptedRuntime(responses: ((request: CapturedRequest) => AssistantMessage)[]): {
  runtime: ModelRuntime;
  requests: CapturedRequest[];
} {
  const requests: CapturedRequest[] = [];
  const makeStream = (_model: unknown, context: { messages: never[] }): AssistantMessageEventStream => {
    const messages = context.messages as never[];
    const request: CapturedRequest = {
      declaredTools: getCurrentTools(messages).map((tool) => tool.name),
      systemPrompt: systemTextOf(messages),
      messages,
    };
    requests.push(request);
    const message = responses[Math.min(requests.length - 1, responses.length - 1)](request);
    const stream = createAssistantMessageEventStream();
    queueMicrotask(() => {
      stream.push({ type: "done", reason: message.stopReason, message } as AssistantMessageEvent);
    });
    return stream;
  };
  const runtime = {
    stream: makeStream,
    streamSimple: makeStream,
    getModel: () => MODEL,
    getAuth: async () => undefined,
    hasConfiguredAuth: () => true,
    checkAuth: async () => undefined,
  };
  return { runtime: runtime as unknown as ModelRuntime, requests };
}

async function runSession(
  responses: ((request: CapturedRequest) => AssistantMessage)[],
): Promise<{ requests: CapturedRequest[]; session: AgentSession }> {
  const dir = mkdtempSync(join(root, "session-"));
  const { runtime, requests } = scriptedRuntime(responses);
  const resourceLoader = new DefaultResourceLoader({
    cwd: dir,
    agentDir: dir,
    noSkills: true,
    extensionFactories: [...builtinExtensionFactories(), DEFERRED_TOOL, PROJECTION],
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd: dir,
    agentDir: dir,
    sessionManager: SessionManager.inMemory(dir),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false } }),
    resourceLoader,
    modelRuntime: runtime,
    model: MODEL as never,
    thinkingLevel: "off",
  });
  session.setActiveToolsByName(["read", "tool_search"]);
  await session.prompt("search for web tools");
  return { requests, session };
}

describe("tool_search declaration stability", () => {
  it("keeps the declared tools and system prompt unchanged after loading a deferred tool", async () => {
    const { requests, session } = await runSession([
      () =>
        assistantMessage({
          content: [{ type: "toolCall", id: "call-1", name: "tool_search", arguments: { query: "web search" } }],
          stopReason: "toolUse",
        }),
      () => assistantMessage({ content: [{ type: "text", text: "done" }] }),
    ]);

    expect(requests).toHaveLength(2);
    expect(requests[0].declaredTools).not.toContain("web_search");
    expect(requests[1].declaredTools).toEqual(requests[0].declaredTools);
    expect(requests[1].systemPrompt).toBe(requests[0].systemPrompt);
    expect(session.getActiveToolNames()).toContain("web_search");
    const toolResultText = JSON.stringify(requests[1].messages.at(-1));
    expect(toolResultText).toContain("## web_search");
    expect(toolResultText).toContain("Search the web through the test backend.");
    session.dispose();
  });
});
