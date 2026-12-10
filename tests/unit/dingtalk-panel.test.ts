import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  fetchDingTalkStatus: vi.fn(),
  startDingTalkLogin: vi.fn(),
  startDingTalkLogout: vi.fn(),
}));

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

vi.mock("@/lib/client/dingtalk-io", () => io);

import {
  dingtalkPanel,
  openDingTalk,
  reloadDingTalkStatus,
  signInToDingTalk,
  signOutOfDingTalk,
} from "@/lib/client/dingtalk-panel";
import type { DingTalkAuthSnapshot } from "@/lib/shared/dingtalk-auth";

const VERSION = { current: "1.0.72", required: "0.2.14", outdated: false };

const NOT_INSTALLED: DingTalkAuthSnapshot = {
  phase: "not-installed",
  account: null,
  reason: null,
  detail: null,
  version: { current: null, required: "0.2.14", outdated: false },
  tokenExpired: false,
};

const SIGNED_OUT: DingTalkAuthSnapshot = {
  phase: "signed-out",
  account: null,
  reason: null,
  detail: null,
  version: VERSION,
  tokenExpired: false,
};

const SIGNED_IN: DingTalkAuthSnapshot = {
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
  version: VERSION,
  tokenExpired: false,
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
  io.startDingTalkLogin.mockResolvedValue(undefined);
  io.startDingTalkLogout.mockResolvedValue(undefined);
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
    let resolve: (status: DingTalkAuthSnapshot) => void = () => {};
    io.fetchDingTalkStatus.mockImplementation(
      () => new Promise<DingTalkAuthSnapshot>((done) => (resolve = done)),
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

describe("dingtalk panel actions", () => {
  it("sends a sign-in request and reads the state again afterwards", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    await openPage();

    await signInToDingTalk();
    await settle();

    expect(io.startDingTalkLogin).toHaveBeenCalledTimes(1);
    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(2);
    expect(dingtalkPanel.get()).toMatchObject({ acting: false, actionError: null });
  });

  it("sends a sign-out request from the signed-in state", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    await openPage();

    await signOutOfDingTalk();
    await settle();

    expect(io.startDingTalkLogout).toHaveBeenCalledTimes(1);
  });

  it("keeps the error code from a stubbed action so the view can say what happened", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    io.startDingTalkLogin.mockRejectedValue(new Error("not_implemented"));
    await openPage();

    await signInToDingTalk();
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ acting: false, actionError: "not_implemented" });
    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(1);
  });

  it("shows the action as busy until the request settles", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    let finish: () => void = () => {};
    io.startDingTalkLogin.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await openPage();

    const pending = signInToDingTalk();
    await settle();

    expect(dingtalkPanel.get().acting).toBe(true);

    finish();
    await pending;
    await settle();

    expect(dingtalkPanel.get().acting).toBe(false);
  });

  it("drops an action result that lands after the page is released", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    let finish: () => void = () => {};
    io.startDingTalkLogin.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await openPage();

    const pending = signInToDingTalk();
    await settle();
    dingtalkPanel.release();
    finish();
    await pending;
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ acting: false, actionError: null });
  });
});
