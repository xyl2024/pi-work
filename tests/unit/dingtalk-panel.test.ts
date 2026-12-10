import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  fetchDingTalkStatus: vi.fn(),
  fetchDingTalkProfiles: vi.fn(),
  startDingTalkLogin: vi.fn(),
  startDingTalkLogout: vi.fn(),
  fetchDingTalkLoginFrame: vi.fn(),
  startDingTalkProfileSwitch: vi.fn(),
  dingTalkActionFailure: vi.fn((error: unknown) => ({
    code: error instanceof Error ? error.message : String(error),
    detail: null as string | null,
  })),
}));

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

vi.mock("@/lib/client/dingtalk-io", () => io);

import {
  cancelDingTalkLogin,
  dingtalkPanel,
  openDingTalk,
  reloadDingTalkStatus,
  signInToDingTalk,
  signOutOfDingTalk,
  switchDingTalkProfile,
} from "@/lib/client/dingtalk-panel";
import type { DingTalkAuthSnapshot } from "@/lib/shared/dingtalk-auth";
import type { DingTalkLoginFrame } from "@/lib/shared/dingtalk-login";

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

const PROFILES = {
  currentId: "ding-acme:u1",
  profiles: [
    { id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: true },
    { id: "ding-beta:u2", corpName: "Beta", userName: "Li Si", current: false },
  ],
  error: null,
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

function frame(partial: Partial<DingTalkLoginFrame> = {}): DingTalkLoginFrame {
  return {
    sessionId: 7,
    chunk: "",
    cursor: 0,
    pending: true,
    exitCode: null,
    phase: "waiting",
    detail: null,
    auth: null,
    ...partial,
  };
}

beforeEach(() => {
  dingtalkPanel.release();
  vi.clearAllMocks();
  io.fetchDingTalkStatus.mockResolvedValue(NOT_INSTALLED);
  io.fetchDingTalkProfiles.mockResolvedValue(PROFILES);
  io.startDingTalkLogin.mockResolvedValue(frame());
  io.fetchDingTalkLoginFrame.mockResolvedValue(frame());
  io.startDingTalkLogout.mockResolvedValue(undefined);
  io.startDingTalkProfileSwitch.mockResolvedValue(undefined);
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

describe("dingtalk panel identities", () => {
  it("lists the dws identities once a login is read", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);

    await openPage();

    expect(io.fetchDingTalkProfiles).toHaveBeenCalledTimes(1);
    expect(dingtalkPanel.get().profiles).toEqual(PROFILES);
  });

  it("does not ask dws for identities while nobody is signed in", async () => {
    await openPage();

    expect(io.fetchDingTalkProfiles).not.toHaveBeenCalled();
    expect(dingtalkPanel.get().profiles).toBeNull();
  });

  it("keeps the login state when the identity list cannot be read", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    io.fetchDingTalkProfiles.mockRejectedValue(new Error("HTTP 502"));

    await openPage();

    expect(dingtalkPanel.get()).toMatchObject({
      loaded: true,
      loadError: null,
      status: SIGNED_IN,
      profiles: { profiles: [], currentId: null, error: "HTTP 502" },
    });
  });

  it("keeps what dws said when dws itself cannot list identities", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    io.fetchDingTalkProfiles.mockResolvedValue({
      profiles: [],
      currentId: null,
      error: "dws exited with 3: unknown flag: -f",
    });

    await openPage();

    expect(dingtalkPanel.get().status).toEqual(SIGNED_IN);
    expect(dingtalkPanel.get().profiles?.error).toBe("dws exited with 3: unknown flag: -f");
  });

  it("forgets the identities once the account signs out", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    await openPage();
    expect(dingtalkPanel.get().profiles).toEqual(PROFILES);

    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    reloadDingTalkStatus();
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ status: SIGNED_OUT, profiles: null });
  });

  it("switches identity by the stable profile id and reads the state again", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    await openPage();

    await switchDingTalkProfile("ding-beta:u2");
    await settle();

    expect(io.startDingTalkProfileSwitch).toHaveBeenCalledWith("ding-beta:u2");
    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(2);
    expect(dingtalkPanel.get()).toMatchObject({ acting: false, actionError: null });
  });

  it("keeps the dws words and the exit code from a failed switch", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    io.dingTalkActionFailure.mockReturnValueOnce({
      code: "dws_failed",
      detail: "dws exited with 3: unknown profile",
    });
    io.startDingTalkProfileSwitch.mockRejectedValue(new Error("HTTP 502"));
    await openPage();

    await switchDingTalkProfile("gone:u9");
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({
      acting: false,
      actionError: "dws_failed",
      actionDetail: "dws exited with 3: unknown profile",
    });
    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(1);
  });
});

describe("dingtalk panel actions", () => {
  it("sends a sign-in request and keeps the device login session", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    io.startDingTalkLogin.mockResolvedValue(frame({ chunk: "open the link\n", cursor: 14 }));
    await openPage();

    await signInToDingTalk();
    await settle();

    expect(io.startDingTalkLogin).toHaveBeenCalledTimes(1);
    expect(dingtalkPanel.get()).toMatchObject({
      acting: false,
      actionError: null,
      login: { sessionId: 7, cursor: 14, output: "open the link\n", pending: true },
    });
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
    let finish: (value: DingTalkLoginFrame) => void = () => {};
    io.startDingTalkLogin.mockImplementation(
      () => new Promise<DingTalkLoginFrame>((resolve) => (finish = resolve)),
    );
    await openPage();

    const pending = signInToDingTalk();
    await settle();

    expect(dingtalkPanel.get().acting).toBe(true);

    finish(frame());
    await pending;
    await settle();

    expect(dingtalkPanel.get().acting).toBe(false);
  });

  it("drops an action result that lands after the page is released", async () => {
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    let finish: (value: DingTalkLoginFrame) => void = () => {};
    io.startDingTalkLogin.mockImplementation(
      () => new Promise<DingTalkLoginFrame>((resolve) => (finish = resolve)),
    );
    await openPage();

    const pending = signInToDingTalk();
    await settle();
    dingtalkPanel.release();
    finish(frame());
    await pending;
    await settle();

    expect(dingtalkPanel.get()).toMatchObject({ acting: false, actionError: null });
  });
});

describe("dingtalk device login polling", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_OUT);
    await openPage();
  });

  afterEach(() => {
    dingtalkPanel.release();
    vi.useRealTimers();
  });

  it("polls every two seconds while the device login runs", async () => {
    await signInToDingTalk();

    await vi.advanceTimersByTimeAsync(1_999);
    expect(io.fetchDingTalkLoginFrame).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledTimes(2);
  });

  it("asks for the output after the cursor and appends only the new part", async () => {
    io.startDingTalkLogin.mockResolvedValue(frame({ chunk: "code ABCD\n", cursor: 10 }));
    await signInToDingTalk();

    io.fetchDingTalkLoginFrame.mockResolvedValue(frame({ chunk: "waiting\n", cursor: 18 }));
    await vi.advanceTimersByTimeAsync(2_000);

    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledWith(7, 10);
    expect(dingtalkPanel.get().login).toMatchObject({
      cursor: 18,
      output: "code ABCD\nwaiting\n",
      pending: true,
    });
  });

  it("stops polling and reads the login state once dws reports a login", async () => {
    await signInToDingTalk();
    io.fetchDingTalkStatus.mockResolvedValue(SIGNED_IN);
    io.fetchDingTalkLoginFrame.mockResolvedValue(
      frame({ pending: false, phase: "signed-in", exitCode: 0, auth: SIGNED_IN }),
    );

    await vi.advanceTimersByTimeAsync(2_000);
    await settle();

    expect(io.fetchDingTalkStatus).toHaveBeenCalledTimes(2);
    expect(dingtalkPanel.get()).toMatchObject({
      status: SIGNED_IN,
      login: { pending: false, phase: "signed-in", exitCode: 0 },
    });

    await vi.advanceTimersByTimeAsync(6_000);
    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledTimes(1);
  });

  it("stops polling and keeps the failure reason when the process dies", async () => {
    await signInToDingTalk();
    io.fetchDingTalkLoginFrame.mockResolvedValue(
      frame({ pending: false, phase: "failed", exitCode: 3, detail: "access denied" }),
    );

    await vi.advanceTimersByTimeAsync(2_000);
    await settle();

    expect(dingtalkPanel.get().login).toMatchObject({
      pending: false,
      phase: "failed",
      exitCode: 3,
      detail: "access denied",
    });

    await vi.advanceTimersByTimeAsync(6_000);
    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledTimes(1);
  });

  it("marks the login failed when the server forgot the session", async () => {
    await signInToDingTalk();
    io.fetchDingTalkLoginFrame.mockResolvedValue(null);

    await vi.advanceTimersByTimeAsync(2_000);
    await settle();

    expect(dingtalkPanel.get().login).toMatchObject({ pending: false, phase: "failed" });

    await vi.advanceTimersByTimeAsync(6_000);
    expect(io.fetchDingTalkLoginFrame).toHaveBeenCalledTimes(1);
  });

  it("stops polling once the page is released", async () => {
    await signInToDingTalk();

    dingtalkPanel.release();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(io.fetchDingTalkLoginFrame).not.toHaveBeenCalled();
  });

  it("stops polling after a cancel", async () => {
    await signInToDingTalk();

    cancelDingTalkLogin();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(io.fetchDingTalkLoginFrame).not.toHaveBeenCalled();
    expect(dingtalkPanel.get().login).toMatchObject({ sessionId: null, pending: false });
  });
});
