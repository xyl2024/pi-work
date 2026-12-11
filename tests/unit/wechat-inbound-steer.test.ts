import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  sendTextMessage: vi.fn<(message: { text: string; to: string }) => Promise<void>>(async () => {}),
  newClientId: vi.fn(() => "client-1"),
  logSessionEvent: vi.fn(),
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
vi.mock("@/lib/server/wechat", () => ({
  api: {
    sendTyping: mocks.sendTyping,
    sendTextMessage: mocks.sendTextMessage,
    newClientId: mocks.newClientId,
  },
}));
vi.mock("@/lib/server/wechat/sessions-log", () => ({ logSessionEvent: mocks.logSessionEvent }));

import { handleInbound } from "@/lib/server/wechat/inbound";
import { parseSteerCommand } from "@/lib/server/wechat/steer";
import type { ChannelRecord } from "@/lib/shared/channels/types";

interface TurnSpec {
  prompt: string;
  timeoutMs?: number;
  abortSources?: Array<{ signal: AbortSignal; reason: string }>;
}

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

function completedTurn(text: string) {
  return {
    status: "completed",
    text,
    hasReply: true,
    error: null,
    stopReason: "end_turn",
    sessionId: "turn-key",
    realSessionId: "real-session",
  };
}

function heldTurn(onStarted: () => void) {
  return (spec: TurnSpec) => {
    onStarted();
    return new Promise((resolve) => {
      const source = spec.abortSources?.[0];
      source?.signal.addEventListener(
        "abort",
        () =>
          resolve({
            status: "cancelled",
            text: "",
            hasReply: false,
            error: source.reason,
            stopReason: null,
            sessionId: "turn-key",
            realSessionId: "real-session",
          }),
        { once: true },
      );
    });
  };
}

function specs(): TurnSpec[] {
  return mocks.runTurnRpcSession.mock.calls.map((call) => call[0] as TurnSpec);
}

function replyTexts(): string[] {
  return mocks.sendTextMessage.mock.calls.map((call) => (call[0] as { text: string }).text);
}

let dir: string;
const originalLogFile = process.env.PI_WORK_LOG_FILE;

beforeAll(() => {
  process.env.PI_WORK_LOG_FILE = "off";
  dir = mkdtempSync(join(tmpdir(), "pi-work-wechat-steer-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  if (originalLogFile === undefined) delete process.env.PI_WORK_LOG_FILE;
  else process.env.PI_WORK_LOG_FILE = originalLogFile;
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getChannel.mockReturnValue(channelRecord());
  mocks.loadChannelAccount.mockReturnValue({ baseUrl: "http://localhost", token: "token" });
  mocks.claimMessage.mockReturnValue("accepted");
  mocks.runTurnRpcSession.mockResolvedValue(completedTurn("done"));
});

describe("parseSteerCommand", () => {
  it("strips the prefix and keeps the rest verbatim", () => {
    expect(parseSteerCommand("/steer 换个方向\n先看日志")).toBe("换个方向\n先看日志");
    expect(parseSteerCommand("  /steer   看一下  ")).toBe("看一下");
    expect(parseSteerCommand("/STEER 大写")).toBe("大写");
  });

  it("returns an empty body for a bare command and null for anything else", () => {
    expect(parseSteerCommand("/steer")).toBe("");
    expect(parseSteerCommand("/steer ")).toBe("");
    expect(parseSteerCommand("/steering 不是插话")).toBeNull();
    expect(parseSteerCommand("/steerx")).toBeNull();
    expect(parseSteerCommand("普通消息 /steer")).toBeNull();
  });
});

describe("wechat inbound turns", () => {
  it("runs a channel turn with no deadline", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "hello" });

    expect(specs()[0].timeoutMs).toBeUndefined();
    expect(specs()[0].abortSources?.[0].reason).toBe("steer");
    expect(replyTexts()).toEqual(["done"]);
  });

  it("aborts the running turn and runs the steered text as the next turn", async () => {
    mocks.runTurnRpcSession.mockImplementationOnce(heldTurn(() => {}));
    const running = handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "跑全量测试" });
    await vi.waitFor(() => expect(mocks.runTurnRpcSession).toHaveBeenCalledTimes(1));

    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "/steer 先别跑了，改看日志" });
    await running;

    expect(specs().map((spec) => spec.prompt)).toEqual(["跑全量测试", "先别跑了，改看日志"]);
    expect(specs()[0].abortSources?.[0].signal.aborted).toBe(true);
    expect(replyTexts()).toEqual(["done"]);
    expect(mocks.pushActivity).toHaveBeenCalledWith("ch-1", expect.objectContaining({ kind: "steer" }));
  });

  it("queues a message without the prefix behind the running turn", async () => {
    const finish: Array<() => void> = [];
    mocks.runTurnRpcSession.mockImplementationOnce(
      (spec: TurnSpec) =>
        new Promise((resolve) => {
          finish.push(() => resolve(completedTurn(`reply for ${spec.prompt}`)));
        }),
    );
    const running = handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "一" });
    await vi.waitFor(() => expect(mocks.runTurnRpcSession).toHaveBeenCalledTimes(1));

    const queued = handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "二" });
    await vi.waitFor(() => expect(mocks.claimMessage).toHaveBeenCalledTimes(2));
    expect(mocks.runTurnRpcSession).toHaveBeenCalledTimes(1);
    expect(specs()[0].abortSources?.[0].signal.aborted).toBe(false);

    finish[0]();
    await running;
    await queued;

    expect(specs().map((spec) => spec.prompt)).toEqual(["一", "二"]);
    expect(replyTexts()).toEqual(["reply for 一", "done"]);
  });

  it("falls back to a normal turn when nothing is running", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "/steer 顺便看看 CI" });

    expect(specs().map((spec) => spec.prompt)).toEqual(["顺便看看 CI"]);
    expect(replyTexts()).toEqual(["done"]);
  });

  it("answers a bare command with the usage hint instead of running a turn", async () => {
    await handleInbound({ channelId: "ch-1", fromUserId: "u-1", text: "/steer" });

    expect(mocks.runTurnRpcSession).not.toHaveBeenCalled();
    expect(replyTexts()).toHaveLength(1);
    expect(replyTexts()[0]).toContain("/steer");
    expect(mocks.markProcessed).toHaveBeenCalledWith("ch-1", "message-key");
  });
});
