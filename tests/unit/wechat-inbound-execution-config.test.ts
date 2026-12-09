import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChannelRecord } from "@/lib/shared/channels/types";

const mocks = vi.hoisted(() => ({
  runTurnRpcSession: vi.fn(),
  getChannel: vi.fn(),
  updateChannel: vi.fn(),
  pushActivity: vi.fn(),
  rememberRecipient: vi.fn(),
  loadChannelAccount: vi.fn(),
  claimMessage: vi.fn(),
  buildMessageKey: vi.fn(() => "message-key"),
  abandonMessage: vi.fn(),
  markProcessed: vi.fn(),
  isPathAllowed: vi.fn(() => true),
  getAllowedRoots: vi.fn(async () => [] as string[]),
  sendTyping: vi.fn(async () => {}),
  sendTextMessage: vi.fn(async () => {}),
  newClientId: vi.fn(() => "client-1"),
  logSessionEvent: vi.fn(),
  readModelCatalog: vi.fn(),
  listDeclarableTools: vi.fn(() => [] as { name: string }[]),
}));

vi.mock("@/lib/server/turn/rpc-factory", () => ({ runTurnRpcSession: mocks.runTurnRpcSession }));
vi.mock("@/lib/server/channels", () => ({
  getChannel: mocks.getChannel,
  updateChannel: mocks.updateChannel,
}));
vi.mock("@/lib/server/channels/activity", () => ({ pushActivity: mocks.pushActivity }));
vi.mock("@/lib/server/channels/recipients", () => ({ rememberRecipient: mocks.rememberRecipient }));
vi.mock("@/lib/server/channels/credentials", () => ({ loadChannelAccount: mocks.loadChannelAccount }));
vi.mock("@/lib/server/channels/messages", () => ({
  buildMessageKey: mocks.buildMessageKey,
  claimMessage: mocks.claimMessage,
  abandonMessage: mocks.abandonMessage,
  markProcessed: mocks.markProcessed,
}));
vi.mock("@/lib/server/file-access", () => ({
  isPathAllowed: mocks.isPathAllowed,
  getAllowedRoots: mocks.getAllowedRoots,
}));
vi.mock("@/lib/server/execution-catalog", () => ({ readModelCatalog: mocks.readModelCatalog }));
vi.mock("@/lib/server/tool-catalog", () => ({ listDeclarableTools: mocks.listDeclarableTools }));
vi.mock("@/lib/server/wechat", () => ({
  api: {
    sendTyping: mocks.sendTyping,
    sendTextMessage: mocks.sendTextMessage,
    newClientId: mocks.newClientId,
  },
}));
vi.mock("@/lib/server/wechat/sessions-log", () => ({ logSessionEvent: mocks.logSessionEvent }));

let dir: string;
const originalLogFile = process.env.PI_WORK_LOG_FILE;
let handleInbound: typeof import("@/lib/server/wechat/inbound").handleInbound;

function channelRecord(overrides: Partial<ChannelRecord> = {}): ChannelRecord {
  return {
    id: "ch-1",
    name: "测试频道",
    provider: "wechat",
    status: "connected",
    workspaceId: dir,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "never" },
    currentSessionId: null,
    syncBuf: "",
    accountId: null,
    userId: null,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function catalog(): { catalog: unknown; error: null } {
  return {
    catalog: {
      available: [
        { provider: "anthropic", id: "claude-x", name: "Claude X" },
        { provider: "openai", id: "gpt-5", name: "GPT-5" },
      ],
      thinkingLevels: {
        "anthropic:claude-x": ["off", "low", "medium", "high"],
        "openai:gpt-5": ["off", "minimal", "low"],
      },
      defaultModel: { provider: "openai", modelId: "gpt-5" },
    },
    error: null,
  };
}

beforeAll(() => {
  process.env.PI_WORK_LOG_FILE = "off";
  dir = mkdtempSync(join(tmpdir(), "pi-work-wechat-exec-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  if (originalLogFile === undefined) delete process.env.PI_WORK_LOG_FILE;
  else process.env.PI_WORK_LOG_FILE = originalLogFile;
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  ({ handleInbound } = await import("@/lib/server/wechat/inbound"));
  mocks.getChannel.mockReturnValue(channelRecord());
  mocks.loadChannelAccount.mockReturnValue({ baseUrl: "http://localhost", token: "token" });
  mocks.claimMessage.mockReturnValue("accepted");
  mocks.readModelCatalog.mockResolvedValue(catalog());
  mocks.listDeclarableTools.mockReturnValue([{ name: "bash" }, { name: "read" }, { name: "edit" }]);
  mocks.runTurnRpcSession.mockResolvedValue({
    status: "completed",
    text: "channel reply",
    hasReply: true,
    error: null,
    stopReason: null,
    sessionId: "turn-key",
    realSessionId: "real-session",
  });
});

function specOf(call = 0): Record<string, unknown> {
  return mocks.runTurnRpcSession.mock.calls[call][0];
}

describe("wechat inbound runs on the channel execution config", () => {
  it("hands the channel's model, reasoning, tools and sandbox to a cold start", async () => {
    mocks.getChannel.mockReturnValue(
      channelRecord({
        modelProvider: "anthropic",
        modelId: "claude-x",
        thinkingLevel: "medium",
        toolNames: ["bash", "read"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
      }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({
      cwd: dir,
      prompt: "hello",
      model: { provider: "anthropic", modelId: "claude-x" },
      thinkingLevel: "medium",
      toolNames: ["bash", "read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      session: { kind: "fresh" },
    });
  });

  it("re-applies the whole execution config when continuing the channel's session", async () => {
    mocks.getChannel.mockReturnValue(
      channelRecord({
        currentSessionId: "existing-session",
        modelProvider: "anthropic",
        modelId: "claude-x",
        thinkingLevel: "high",
        toolNames: ["bash"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
      }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "follow up" });

    expect(specOf()).toMatchObject({
      model: { provider: "anthropic", modelId: "claude-x" },
      thinkingLevel: "high",
      toolNames: ["bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      applyExecutionOnReuse: true,
      session: { kind: "reuse", sessionId: "existing-session" },
    });
  });

  it("marks the session it starts with the channel it came from", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({ channelId: "ch-1", source: "channel" });
  });

  it("opts a cold start into the same re-apply so the next reuse keeps working", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({ applyExecutionOnReuse: true, session: { kind: "fresh" } });
  });

  it("lets pi pick the model when the channel's model no longer exists", async () => {
    mocks.getChannel.mockReturnValue(
      channelRecord({ modelProvider: "anthropic", modelId: "claude-gone", thinkingLevel: "high" }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    const spec = specOf();
    expect(spec.model).toBeUndefined();
    expect(spec.thinkingLevel).toBe("low");
  });

  it("converges a junk reasoning level instead of failing the turn", async () => {
    mocks.getChannel.mockReturnValue(channelRecord({ thinkingLevel: "turbo" }));

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf().thinkingLevel).toBe("low");
    expect(mocks.sendTextMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "channel reply" }));
  });

  it("falls back to auto-deny when the channel's sandbox value is not one of the two options", async () => {
    mocks.getChannel.mockReturnValue(
      channelRecord({ sandboxPolicy: { mode: "workspace-write", approval: "ask" } }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf().sandboxPolicy).toEqual({ mode: "workspace-write", approval: "never" });
  });

  it("degrades every stale field without writing the channel record back", async () => {
    const stale = channelRecord({
      currentSessionId: "existing-session",
      modelProvider: "anthropic",
      modelId: "claude-gone",
      thinkingLevel: "max",
      toolNames: ["gone"],
      sandboxPolicy: { mode: "read-only", approval: "never" },
    });
    const snapshot = JSON.parse(JSON.stringify(stale));
    mocks.getChannel.mockReturnValue(stale);

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({
      thinkingLevel: "low",
      sandboxPolicy: { mode: "workspace-write", approval: "never" },
      session: { kind: "reuse", sessionId: "existing-session" },
    });
    expect(specOf().model).toBeUndefined();
    expect(stale).toEqual(snapshot);
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(mocks.sendTextMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "channel reply" }));
    expect(mocks.markProcessed).toHaveBeenCalledWith("ch-1", "message-key");
  });

  it("hands a cold start only the tool names this build still declares", async () => {
    const stored = channelRecord({ toolNames: ["bash", "gone-tool", "read*"] });
    const snapshot = JSON.parse(JSON.stringify(stored));
    mocks.getChannel.mockReturnValue(stored);

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(mocks.listDeclarableTools).toHaveBeenCalledWith({ cwd: dir, source: "user" });
    expect(specOf().toolNames).toEqual(["bash", "read*"]);
    expect(stored).toEqual(snapshot);
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(mocks.sendTextMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "channel reply" }));
  });

  it("leaves the tool set alone when the channel takes all of them", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(mocks.listDeclarableTools).not.toHaveBeenCalled();
    expect(specOf().toolNames).toBe("all");
  });

  it("still replies when the model catalog cannot be read", async () => {
    mocks.readModelCatalog.mockRejectedValue(new Error("catalog down"));
    mocks.getChannel.mockReturnValue(
      channelRecord({ modelProvider: "anthropic", modelId: "claude-x", thinkingLevel: "high" }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({ model: { provider: "anthropic", modelId: "claude-x" }, thinkingLevel: "high" });
    expect(mocks.sendTextMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "channel reply" }));
  });

  it("keeps the channel's picks when the catalog comes back empty", async () => {
    mocks.readModelCatalog.mockResolvedValue({
      catalog: { available: [], thinkingLevels: {}, defaultModel: null },
      error: "models.json unreadable",
    });
    mocks.getChannel.mockReturnValue(
      channelRecord({ modelProvider: "anthropic", modelId: "claude-x", thinkingLevel: "high" }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specOf()).toMatchObject({ model: { provider: "anthropic", modelId: "claude-x" }, thinkingLevel: "high" });
    expect(mocks.sendTextMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "channel reply" }));
  });

  it("does not probe the model catalog when the channel sets neither model nor reasoning", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(mocks.readModelCatalog).not.toHaveBeenCalled();
  });

  it("reads the model catalog at most once per turn burst", async () => {
    mocks.getChannel.mockReturnValue(channelRecord({ modelProvider: "anthropic", modelId: "claude-x" }));

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "again" });

    expect(mocks.readModelCatalog).toHaveBeenCalledTimes(1);
  });

  it("keeps /new to a session reset without touching the execution config", async () => {
    mocks.getChannel.mockReturnValue(
      channelRecord({ currentSessionId: "existing-session", modelProvider: "anthropic", modelId: "claude-x" }),
    );

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "/new" });

    expect(mocks.runTurnRpcSession).not.toHaveBeenCalled();
    expect(mocks.updateChannel).toHaveBeenCalledTimes(1);
    expect(mocks.updateChannel).toHaveBeenCalledWith("ch-1", { currentSessionId: null });
    expect(mocks.pushActivity).toHaveBeenCalledWith("ch-1", { kind: "session_reset", fromUserId: "u-1" });
  });
});
