import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUpdates: vi.fn(),
  notifyStart: vi.fn(async () => {}),
  getChannel: vi.fn(),
  updateChannel: vi.fn(),
  registerWorker: vi.fn(),
  startChannel: vi.fn(() => true),
  loadChannelAccount: vi.fn(() => ({ baseUrl: "http://localhost", token: "token" })),
  handleInbound: vi.fn(),
  clearChannelMessages: vi.fn(),
  pruneMessages: vi.fn(),
  pushActivity: vi.fn(),
  clearWorkerHealth: vi.fn(),
  updateWorkerHealth: vi.fn(),
}));

vi.mock("@/lib/server/wechat", () => ({
  api: { getUpdates: mocks.getUpdates, notifyStart: mocks.notifyStart },
}));
vi.mock("@/lib/server/channels/db", () => ({
  getChannel: mocks.getChannel,
  updateChannel: mocks.updateChannel,
}));
vi.mock("@/lib/server/channels/manager", () => ({
  registerWorker: mocks.registerWorker,
  startChannel: mocks.startChannel,
}));
vi.mock("@/lib/server/channels/credentials", () => ({ loadChannelAccount: mocks.loadChannelAccount }));
vi.mock("@/lib/server/wechat/inbound", () => ({ handleInbound: mocks.handleInbound }));
vi.mock("@/lib/server/channels/messages", () => ({
  clearChannelMessages: mocks.clearChannelMessages,
  pruneMessages: mocks.pruneMessages,
}));
vi.mock("@/lib/server/channels/activity", () => ({ pushActivity: mocks.pushActivity }));
vi.mock("@/lib/server/channels/health", () => ({
  clearWorkerHealth: mocks.clearWorkerHealth,
  updateWorkerHealth: mocks.updateWorkerHealth,
}));

import { createWeChatWorker } from "@/lib/server/channels/wechat-worker";

function channelRecord() {
  return {
    id: "ch-1",
    name: "测试连接",
    provider: "wechat",
    status: "connected",
    workspaceId: "/tmp",
    currentSessionId: null,
    syncBuf: "",
  };
}

function message(text: string) {
  return {
    from_user_id: "u-1",
    message_id: 1,
    create_time_ms: 1,
    item_list: [{ type: 1, text_item: { text } }],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.getChannel.mockReturnValue(channelRecord());
  mocks.getUpdates.mockResolvedValue({ msgs: [] });
  mocks.handleInbound.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("wechat worker polling", () => {
  it("keeps polling while an inbound turn is still running", async () => {
    let releaseTurn: () => void = () => {};
    mocks.handleInbound.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseTurn = resolve;
        }),
    );
    mocks.getUpdates.mockResolvedValueOnce({ msgs: [message("跑全量测试")] });

    const worker = createWeChatWorker("ch-1");
    worker.start();

    await vi.advanceTimersByTimeAsync(1500);
    expect(mocks.handleInbound).toHaveBeenCalledTimes(1);
    expect(mocks.getUpdates.mock.calls.length).toBeGreaterThanOrEqual(2);

    mocks.getUpdates.mockResolvedValueOnce({ msgs: [message("/steer 先别跑了")] });
    await vi.advanceTimersByTimeAsync(1500);
    expect(mocks.handleInbound).toHaveBeenCalledTimes(2);

    releaseTurn();
    worker.stop();
  });

  it("keeps the messages of one batch in order", async () => {
    mocks.getUpdates.mockResolvedValueOnce({ msgs: [message("一"), message("二")] });

    const worker = createWeChatWorker("ch-1");
    worker.start();
    await vi.advanceTimersByTimeAsync(10);
    worker.stop();

    expect(mocks.handleInbound.mock.calls.map((call) => (call[0] as { text: string }).text)).toEqual(["一", "二"]);
  });
});
