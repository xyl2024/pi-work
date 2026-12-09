import { beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  fetchChannels: vi.fn(async (): Promise<import("@/lib/shared/channels/types").ChannelRecord[]> => []),
  createChannel: vi.fn(),
  deleteChannel: vi.fn(async () => {}),
  patchChannel: vi.fn(),
  updateChannelExecution: vi.fn(),
  switchChannelWorkspace: vi.fn(async () => {}),
  fetchWechatLoginStatus: vi.fn(async () => ({ kind: "phase", phase: "waiting" })),
  startWechatLogin: vi.fn(async () => ({
    sessionKey: "session-1",
    qrDataUrl: "data:image/png;base64,",
    qrUrl: "https://example.test/qr",
    expiresAt: 0,
  })),
  submitWechatLoginCode: vi.fn(async () => {}),
}));

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

vi.mock("@/lib/client/channels-io", () => io);

import {
  channelsPanel,
  clearChannelSelection,
  createChannelInStore,
  openChannelDetail,
  openChannelForm,
  saveChannelRename,
  setChannelRenameDraft,
  setChannelExecution,
  setChannelsNameDraft,
  setChannelWorkspaceDraft,
} from "@/lib/client/channels-panel";
import { requestMainViewLeave, setMainViewLeaveConfirm } from "@/lib/client/main-view-leave";
import type { ChannelRecord } from "@/lib/shared/channels/types";
import type { MainViewLeaveIntent } from "@/lib/shared/main-view-leave";

const CHANNEL: ChannelRecord = {
  id: "ch1",
  name: "Team",
  provider: "wechat",
  status: "connected",
  workspaceId: null,
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  toolNames: "all",
  sandboxPolicy: { mode: "workspace-write", approval: "never" },
  currentSessionId: null,
  syncBuf: "",
  accountId: null,
  userId: null,
  createdAt: "",
  updatedAt: "",
};

async function openStore(): Promise<void> {
  channelsPanel.open();
  await Promise.resolve();
  await Promise.resolve();
}

async function openStoreWithChannel(): Promise<void> {
  io.fetchChannels.mockResolvedValue([{ ...CHANNEL }]);
  channelsPanel.release();
  await openStore();
}

beforeEach(async () => {
  channelsPanel.release();
  vi.clearAllMocks();
  setMainViewLeaveConfirm(null);
  await openStore();
});

describe("channels page stack", () => {
  it("stays on browse when a channel is selected", () => {
    openChannelDetail("ch1");

    expect(channelsPanel.pages().map((page) => page.kind)).toEqual(["browse"]);
    expect(channelsPanel.get().selectedChannelId).toBe("ch1");
  });

  it("replaces the selection in place when another channel is picked", () => {
    openChannelDetail("ch1");
    openChannelDetail("ch2");

    expect(channelsPanel.pages().map((page) => page.kind)).toEqual(["browse"]);
    expect(channelsPanel.get().selectedChannelId).toBe("ch2");
  });

  it("adds the create form as the only second page", () => {
    openChannelForm();

    expect(channelsPanel.pages().map((page) => page.kind)).toEqual(["browse", "form"]);
    expect(channelsPanel.currentPage()).toEqual({ kind: "form" });
  });

  it("clears the selection for the narrow container's back gesture", () => {
    openChannelDetail("ch1");
    clearChannelSelection();

    expect(channelsPanel.get().selectedChannelId).toBeNull();
  });
});

describe("channels rename draft", () => {
  it("keeps the save bar quiet while the draft mirrors the saved name", async () => {
    await openStoreWithChannel();
    openChannelDetail("ch1");

    expect(channelsPanel.get().renameDraft).toBeNull();
  });

  it("saves the rename from the draft and goes back to a clean field", async () => {
    await openStoreWithChannel();
    io.patchChannel.mockResolvedValue({ ...CHANNEL, name: "Team 2" });
    openChannelDetail("ch1");
    setChannelRenameDraft("Team 2");

    const result = await saveChannelRename();

    expect(result.ok).toBe(true);
    expect(io.patchChannel).toHaveBeenCalledWith("ch1", { name: "Team 2" });
    expect(channelsPanel.get().renameDraft).toBeNull();
    expect(channelsPanel.get().renameError).toBeNull();
    expect(channelsPanel.get().channels[0].name).toBe("Team 2");
  });

  it("keeps the draft and the error when the rename fails", async () => {
    await openStoreWithChannel();
    io.patchChannel.mockRejectedValue(new Error("upstream down"));
    openChannelDetail("ch1");
    setChannelRenameDraft("Team 2");

    const result = await saveChannelRename();

    expect(result.ok).toBe(false);
    expect(channelsPanel.get().renameDraft).toBe("Team 2");
    expect(channelsPanel.get().renameError).toBe("upstream down");
  });

  it("drops the rename draft when another channel is picked", async () => {
    await openStoreWithChannel();
    openChannelDetail("ch1");
    setChannelRenameDraft("Team 2");

    openChannelDetail("ch2");

    expect(channelsPanel.get().renameDraft).toBeNull();
  });
});

describe("channels draft guard", () => {
  const INTENTS: readonly MainViewLeaveIntent[] = [
    "leave_main_view",
    "switch_main_view",
    "select_object",
    "discard_page_draft",
  ];

  it("asks under every leave intent while the rename draft is unsaved", async () => {
    await openStoreWithChannel();
    const confirm = vi.fn(async () => true);
    setMainViewLeaveConfirm(confirm);

    for (const intent of INTENTS) {
      openChannelDetail("ch1");
      setChannelRenameDraft("Team 2");
      confirm.mockClear();

      await expect(requestMainViewLeave({ view: "channels", intent }), intent).resolves.toBe(true);
      expect(confirm, intent).toHaveBeenCalledTimes(1);
    }
  });

  it("asks under every leave intent while the create form has a draft", async () => {
    const confirm = vi.fn(async () => true);
    setMainViewLeaveConfirm(confirm);

    for (const intent of INTENTS) {
      openChannelForm();
      setChannelsNameDraft("Team");
      confirm.mockClear();

      await expect(requestMainViewLeave({ view: "channels", intent }), intent).resolves.toBe(true);
      expect(confirm, intent).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps the draft when the confirmation is cancelled", async () => {
    await openStoreWithChannel();
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);

    for (const intent of INTENTS) {
      openChannelDetail("ch1");
      setChannelRenameDraft("Team 2");

      await expect(requestMainViewLeave({ view: "channels", intent }), intent).resolves.toBe(false);
      expect(channelsPanel.get().renameDraft, intent).toBe("Team 2");
    }
  });

  it("never asks when every draft is clean", async () => {
    await openStoreWithChannel();
    const confirm = vi.fn(async () => true);
    setMainViewLeaveConfirm(confirm);
    openChannelDetail("ch1");
    setChannelRenameDraft("Team");

    for (const intent of INTENTS) {
      await expect(requestMainViewLeave({ view: "channels", intent }), intent).resolves.toBe(true);
    }

    expect(confirm).not.toHaveBeenCalled();
  });

  it("drops every draft once the user agrees to leave", async () => {
    await openStoreWithChannel();
    setMainViewLeaveConfirm(vi.fn(async () => true));
    openChannelDetail("ch1");
    setChannelRenameDraft("Team 2");
    setChannelsNameDraft("Team 3");
    setChannelWorkspaceDraft("/work/team");

    await requestMainViewLeave({ view: "channels", intent: "leave_main_view" });

    expect(channelsPanel.get().renameDraft).toBeNull();
    expect(channelsPanel.get().nameDraft).toBe("");
    expect(channelsPanel.get().workspaceDraft).toBeNull();
  });
});

describe("channels create form", () => {
  it("creates from the form draft and returns to browse with the new channel selected", async () => {
    io.createChannel.mockResolvedValue({
      id: "ch-new",
      name: "Team",
      provider: "wechat",
      status: "pending",
      workspaceId: null,
      currentSessionId: null,
      syncBuf: "",
      accountId: null,
      userId: null,
      createdAt: "",
      updatedAt: "",
    });

    openChannelForm();
    setChannelsNameDraft("Team");
    setChannelWorkspaceDraft("/work/team");
    const result = await createChannelInStore();

    expect(result.ok).toBe(true);
    expect(io.createChannel).toHaveBeenCalledWith("Team");
    expect(io.switchChannelWorkspace).toHaveBeenCalledWith("ch-new", "/work/team");
    expect(channelsPanel.pages().map((page) => page.kind)).toEqual(["browse"]);
    expect(channelsPanel.get().selectedChannelId).toBe("ch-new");
    expect(channelsPanel.get().nameDraft).toBe("");
  });
});

describe("channels execution config", () => {
  it("saves a change right away and keeps the channel the server returned", async () => {
    await openStoreWithChannel();
    io.updateChannelExecution.mockResolvedValue({ ...CHANNEL, toolNames: ["bash", "read"] });

    const result = await setChannelExecution("ch1", { toolNames: ["bash", "read"] });

    expect(result.ok).toBe(true);
    expect(io.updateChannelExecution).toHaveBeenCalledWith("ch1", { toolNames: ["bash", "read"] });
    expect(channelsPanel.get().channels[0]?.toolNames).toEqual(["bash", "read"]);
  });

  it("keeps the old value and reports why the change was rejected", async () => {
    await openStoreWithChannel();
    io.updateChannelExecution.mockRejectedValue(new Error("invalid_tool_names"));

    const result = await setChannelExecution("ch1", { toolNames: [] });

    expect(result).toEqual({ ok: false, error: "invalid_tool_names" });
    expect(channelsPanel.get().channels[0]?.toolNames).toBe("all");
  });
});
