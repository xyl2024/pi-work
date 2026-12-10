import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  fetchDingTalkStatus: vi.fn(),
}));

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

vi.mock("@/lib/client/dingtalk-io", () => io);

import { dingtalkPanel, openDingTalk, reloadDingTalkStatus } from "@/lib/client/dingtalk-panel";
import type { DingTalkAuthStatus } from "@/lib/shared/dingtalk-auth";

const NOT_INSTALLED: DingTalkAuthStatus = {
  phase: "not-installed",
  account: null,
  reason: null,
  detail: null,
};

const SIGNED_OUT: DingTalkAuthStatus = {
  phase: "signed-out",
  account: null,
  reason: null,
  detail: null,
};

const SIGNED_IN: DingTalkAuthStatus = {
  phase: "signed-in",
  account: {
    corpName: "示例组织",
    userName: "张三",
    expiresAt: "2026-12-31T08:00:00Z",
    tokenValid: true,
    refreshTokenValid: true,
  },
  reason: null,
  detail: null,
};

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function openPage(): Promise<void> {
  openDingTalk();
  await settle();
}

beforeEach(() => {
  dingtalkPanel.release();
  vi.clearAllMocks();
  io.fetchDingTalkStatus.mockResolvedValue(NOT_INSTALLED);
});

afterEach(() => {
  dingtalkPanel.release();
});

describe("dingtalk panel loading", () => {
  it("reads the dws login state once the page opens", async () => {
    await openPage();

    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(1);
    expect(dingtalkPanel.get().loaded).toBe(true);
    expect(dingtalkPanel.get().loading).toBe(false);
    expect(dingtalkPanel.get().status).toEqual(NOT_INSTALLED);
  });

  it("shows the loading phase until the first read settles", async () => {
    let resolve: (status: DingTalkAuthStatus) => void = () => {};
    io.fetchDingTalkStatus.mockImplementation(
      () => new Promise<DingTalkAuthStatus>((done) => (resolve = done)),
    );

    openDingTalk();
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ loading: true, loaded: false, status: null });

    resolve(NOT_INSTALLED);
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ loading: false, loaded: true });
  });

  it("keeps the read error so the view can offer a retry", async () => {
    io.fetchDingTalkStatus.mockRejectedValue(new Error("HTTP 500"));

    await openPage();

    expect(dingtalkPanel.get()).toMatchObject({
      loading: false,
      loaded: false,
      loadError: "HTTP 500",
    });
  });

  it("reads again when the page is opened a second time", async () => {
    await openPage();
    await openPage();

    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(2);
  });

  it("reads again on an explicit reload", async () => {
    await openPage();
    reloadDingTalkStatus();
    await settle();

    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(2);
  });
});

describe("dingtalk panel phases", () => {
  it("switches from not installed to signed out", async () => {
    await openPage();
    expect(dingtalkPanel.get().status?.phase).toBe("not-installed");

    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    reloadDingTalkStatus();
    await settle();

    expect(dingtalkPanel.get().status?.phase).toBe("signed-out");
  });

  it("carries the account through once dws reports a login", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);

    await openPage();

    expect(dingtalkPanel.get().status).toEqual(SIGNED_IN);
  });

  it("keeps the last good status when a later read fails", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    await openPage();

    io.fetchDingTalkStatus.mockRejectedValue(new Error("HTTP 502"));
    reloadDingTalkStatus();
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({
      loaded: false,
      loadError: "HTTP 502",
      status: SIGNED_IN,
    });
  });

  it("drops everything when the store is released", async () => {
    await openPage();

    dingtalkPanel.release();

    expect(dingtalkPanel.get()).toMatchObject({ loaded: false, status: null, loadError: null });
  });
});
