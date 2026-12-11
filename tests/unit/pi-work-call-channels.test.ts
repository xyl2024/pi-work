import { describe, expect, it, vi } from "vitest";
import {
  listChannelSummaries,
  sendWechatMessage,
  type ChannelActionDeps,
} from "@/lib/server/self-tools/channel-actions";
import { MAX_WECHAT_TEXT } from "@/lib/server/self-tools/wechat-limits";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import type { PiWorkCallErrorDetails } from "@/lib/server/self-tools/platform-capabilities";
import type { ChannelRecord } from "@/lib/shared/channels/types";

const RECIPIENT = "wxid_alice@im.wechat";
const CHANNEL_ID = "channel-1";

function channel(overrides: Partial<ChannelRecord> = {}): ChannelRecord {
  return {
    id: CHANNEL_ID,
    name: "我的微信",
    provider: "wechat",
    status: "connected",
    workspaceId: "/repo",
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "never" },
    currentSessionId: null,
    syncBuf: "",
    accountId: "bot-1",
    userId: "bot-user",
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    ...overrides,
  };
}

function deps(overrides: Partial<ChannelActionDeps> = {}) {
  const sendText = vi.fn(async () => ({ ret: 0 }));
  const recordSent = vi.fn();
  const markExpired = vi.fn();
  const base: ChannelActionDeps = {
    listChannels: () => [channel()],
    getChannel: (id) => (id === CHANNEL_ID ? channel() : null),
    loadAccount: () => ({
      baseUrl: "https://wechat.test",
      token: "tok",
      accountId: "bot-1",
      savedAt: "2026-03-01T00:00:00.000Z",
    }),
    listRecipients: () => [
      { userId: RECIPIENT, firstSeenAt: "2026-03-01T00:00:00.000Z", lastSeenAt: "2026-03-02T00:00:00.000Z" },
    ],
    listActivitySenders: () => [],
    sendText,
    newClientId: () => "client-1",
    recordSent,
    markExpired,
  };
  return { deps: { ...base, ...overrides }, sendText, recordSent, markExpired };
}

async function send(params: Parameters<typeof sendWechatMessage>[0], overrides: Partial<ChannelActionDeps> = {}) {
  const spy = deps(overrides);
  const result = await sendWechatMessage(params, spy.deps);
  return { ...spy, result };
}

describe("list_channels", () => {
  it("lists every channel with its status, workspace and the WeChat users that talked to it", () => {
    const { deps: d } = deps();
    const { details, content } = listChannelSummaries(d);
    expect(details.count).toBe(1);
    expect(details.channels[0]).toEqual({
      id: CHANNEL_ID,
      name: "我的微信",
      status: "connected",
      workspaceId: "/repo",
      owner: "bot-user",
      recipients: [{ userId: RECIPIENT, lastSeenAt: "2026-03-02T00:00:00.000Z" }],
    });
    expect(content[0].text).toContain(`id=${CHANNEL_ID}`);
    expect(content[0].text).toContain(`contacts: ${RECIPIENT} (last seen 2026-03-02T00:00:00.000Z)`);
  });

  it("offers the WeChat user bound to the channel even before anyone messages it", () => {
    const { deps: d } = deps({ listRecipients: () => [], listActivitySenders: () => [] });
    const { details, content } = listChannelSummaries(d);
    expect(details.channels[0].owner).toBe("bot-user");
    expect(details.channels[0].recipients).toEqual([]);
    expect(content[0].text).toContain("owner: bot-user");
    expect(content[0].text).toContain("contacts: none yet");
  });

  it("recovers recipients a channel talked to before the recipient table existed", () => {
    const { deps: d } = deps({
      listRecipients: () => [],
      listActivitySenders: () => [{ userId: "old@im.wechat", lastSeenAt: "2026-02-01T00:00:00.000Z" }],
    });
    const { details, content } = listChannelSummaries(d);
    expect(details.channels[0].recipients).toEqual([
      { userId: "old@im.wechat", lastSeenAt: "2026-02-01T00:00:00.000Z" },
    ]);
    expect(content[0].text).toContain("old@im.wechat");
  });

  it("lists a sender once and keeps the freshest sighting when both sources know them", () => {
    const { deps: d } = deps({
      listRecipients: () => [
        { userId: RECIPIENT, firstSeenAt: "2026-01-01T00:00:00.000Z", lastSeenAt: "2026-03-03T00:00:00.000Z" },
      ],
      listActivitySenders: () => [{ userId: RECIPIENT, lastSeenAt: "2026-02-01T00:00:00.000Z" }],
    });
    const { details } = listChannelSummaries(d);
    expect(details.channels[0].recipients).toEqual([{ userId: RECIPIENT, lastSeenAt: "2026-03-03T00:00:00.000Z" }]);
  });

  it("says so when this instance has no channels at all", () => {
    const { deps: d } = deps({ listChannels: () => [] });
    const { details, content } = listChannelSummaries(d);
    expect(details).toEqual({ capability: "list_channels", channels: [], count: 0 });
    expect(content[0].text).toBe("No channels configured.");
  });
});

describe("send_wechat_message — success", () => {
  it("delivers the text verbatim to the recipient through the channel's own credentials", async () => {
    const { sendText, recordSent, result } = await send({
      channelId: CHANNEL_ID,
      recipientId: RECIPIENT,
      text: "构建挂了，看一眼",
    });
    expect(sendText).toHaveBeenCalledWith({
      baseUrl: "https://wechat.test",
      token: "tok",
      to: RECIPIENT,
      text: "构建挂了，看一眼",
      clientId: "client-1",
    });
    expect(recordSent).toHaveBeenCalledWith(CHANNEL_ID, RECIPIENT, "构建挂了，看一眼");
    expect(result.details).toEqual({
      capability: "send_wechat_message",
      channelId: CHANNEL_ID,
      recipientId: RECIPIENT,
      textLength: 8,
      sent: true,
    });
    expect(result.content[0].text).toContain(`Sent to ${RECIPIENT}`);
  });

  it("is reachable through pi_work_call with injected channel deps", async () => {
    const spy = deps();
    const result = await runPiWorkCall(
      {
        action: "call",
        name: "send_wechat_message",
        arguments: { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      },
      { applyChange: vi.fn() } as never,
      { sessionId: "s1" },
      spy.deps,
    );
    expect(result.details).toMatchObject({ capability: "send_wechat_message", sent: true });
    expect(spy.sendText).toHaveBeenCalledTimes(1);
  });

  it("lets the capability schema reject a bad recipient and an over-long body through pi_work_call", async () => {
    const spy = deps();
    const badRecipient = await runPiWorkCall(
      {
        action: "call",
        name: "send_wechat_message",
        arguments: { channelId: CHANNEL_ID, recipientId: "alice", text: "hi" },
      },
      { applyChange: vi.fn() } as never,
      { sessionId: "s1" },
      spy.deps,
    );
    const overLong = await runPiWorkCall(
      {
        action: "call",
        name: "send_wechat_message",
        arguments: { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "a".repeat(MAX_WECHAT_TEXT + 1) },
      },
      { applyChange: vi.fn() } as never,
      { sessionId: "s1" },
      spy.deps,
    );

    expect((badRecipient.details as PiWorkCallErrorDetails).error).toBe("invalid_arguments");
    expect((badRecipient.details as PiWorkCallErrorDetails).failurePaths).toEqual(["arguments.recipientId"]);
    expect((overLong.details as PiWorkCallErrorDetails).error).toBe("invalid_arguments");
    expect((overLong.details as PiWorkCallErrorDetails).failurePaths).toEqual(["arguments.text"]);
    expect(spy.sendText).not.toHaveBeenCalled();
  });

  it("does not mark the channel expired on a clean send", async () => {
    const { markExpired } = await send({ channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" });
    expect(markExpired).not.toHaveBeenCalled();
  });
});

describe("send_wechat_message — validation", () => {
  const cases: Array<[string, Parameters<typeof sendWechatMessage>[0], string]> = [
    ["no channelId", { recipientId: RECIPIENT, text: "hi" }, "channelId is required"],
    ["no recipientId", { channelId: CHANNEL_ID, text: "hi" }, "recipientId is required"],
    [
      "a recipient that is not a WeChat user id",
      { channelId: CHANNEL_ID, recipientId: "alice", text: "hi" },
      "@im.wechat",
    ],
    ["blank text", { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "   " }, "text is required"],
  ];

  for (const [label, params, needle] of cases) {
    it(`rejects ${label} without sending anything`, async () => {
      const { sendText, recordSent, result } = await send(params);
      expect(result.details.error).toBe("validation");
      expect(result.content[0].text).toContain(needle);
      expect(sendText).not.toHaveBeenCalled();
      expect(recordSent).not.toHaveBeenCalled();
    });
  }

  it("rejects text longer than one WeChat message instead of truncating it", async () => {
    const text = "a".repeat(MAX_WECHAT_TEXT + 1);
    const { sendText, result } = await send({ channelId: CHANNEL_ID, recipientId: RECIPIENT, text });
    expect(result.details.error).toBe("validation");
    expect(result.content[0].text).toContain(`${MAX_WECHAT_TEXT} chars`);
    expect(sendText).not.toHaveBeenCalled();
  });

  it("reports an unknown channel as not_found", async () => {
    const { sendText, result } = await send({ channelId: "nope", recipientId: RECIPIENT, text: "hi" });
    expect(result.details.error).toBe("not_found");
    expect(sendText).not.toHaveBeenCalled();
  });

  it("refuses to send through a channel that is not connected", async () => {
    const { sendText, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      { getChannel: () => channel({ status: "disabled" }) },
    );
    expect(result.details.error).toBe("channel_not_connected");
    expect(result.content[0].text).toContain("disabled");
    expect(sendText).not.toHaveBeenCalled();
  });

  it("refuses to send when the channel has no credentials", async () => {
    const { sendText, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      { loadAccount: () => null },
    );
    expect(result.details.error).toBe("no_credentials");
    expect(sendText).not.toHaveBeenCalled();
  });
});

describe("send_wechat_message — failures", () => {
  it("surfaces a non-zero ret as send_failed and records nothing", async () => {
    const { recordSent, markExpired, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      { sendText: async () => ({ ret: 40001, errmsg: "rate limited" }) },
    );
    expect(result.details.error).toBe("send_failed");
    expect(result.content[0].text).toContain("rate limited");
    expect(recordSent).not.toHaveBeenCalled();
    expect(markExpired).not.toHaveBeenCalled();
  });

  it("marks the channel expired when WeChat rejects the token with 401", async () => {
    const { markExpired, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      { sendText: async () => ({ ret: 401, errmsg: "token expired" }) },
    );
    expect(result.details.error).toBe("send_failed");
    expect(markExpired).toHaveBeenCalledWith(CHANNEL_ID);
  });

  it("marks the channel expired when the transport throws a token error", async () => {
    const { markExpired, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      {
        sendText: async () => {
          throw new Error("HTTP 401: invalid token");
        },
      },
    );
    expect(result.details.error).toBe("send_failed");
    expect(markExpired).toHaveBeenCalledWith(CHANNEL_ID);
  });

  it("keeps the channel connected on a network error", async () => {
    const { markExpired, recordSent, result } = await send(
      { channelId: CHANNEL_ID, recipientId: RECIPIENT, text: "hi" },
      {
        sendText: async () => {
          throw new Error("ECONNRESET");
        },
      },
    );
    expect(result.details.error).toBe("send_failed");
    expect(markExpired).not.toHaveBeenCalled();
    expect(recordSent).not.toHaveBeenCalled();
  });
});
