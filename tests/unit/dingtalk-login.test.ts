import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDingTalkLoginSessions,
  DINGTALK_LOGIN_MAX_READS_AFTER_SETTLE,
  DINGTALK_LOGIN_MAX_SESSIONS,
  DWS_AUTH_LOGIN_ARGV,
  readDingTalkLogin,
  startDingTalkLogin,
} from "@/lib/server/dingtalk/login";
import type {
  DingTalkDwsGateway,
  DingTalkDwsStreamOptions,
} from "@/lib/server/dingtalk/dws";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";
import type { DingTalkDwsExit } from "@/lib/server/dingtalk/dws";
import { selectDingTalkLoginDisplay } from "@/lib/shared/dingtalk-login";

interface FakeStream {
  argv: readonly string[];
  push(chunk: string): void;
  exit(exit: DingTalkDwsExit): void;
  cancel: () => void;
}

const SIGNED_OUT: DingTalkDwsOutput = {
  exitCode: 0,
  stdout: JSON.stringify({ authenticated: false }),
  stderr: "",
  notFound: false,
};

const SIGNED_IN: DingTalkDwsOutput = {
  exitCode: 0,
  stdout: JSON.stringify({ authenticated: true, corp_name: "示例组织", user_name: "张三" }),
  stderr: "",
  notFound: false,
};

const VERSION: DingTalkDwsOutput = { exitCode: 0, stdout: "dws 1.0.72", stderr: "", notFound: false };

function fakeDws(auth: DingTalkDwsOutput = SIGNED_OUT) {
  const streams: FakeStream[] = [];
  const stream = vi.fn((argv: readonly string[], options: DingTalkDwsStreamOptions = {}) => {
    let resolveExit: (exit: DingTalkDwsExit) => void = () => {};
    const exited = new Promise<DingTalkDwsExit>((resolve) => {
      resolveExit = resolve;
    });
    const cancel = vi.fn();
    streams.push({
      argv,
      push: (chunk) => options.onStderr?.(chunk),
      exit: (exit) => resolveExit(exit),
      cancel,
    });
    return { exited, cancel };
  });
  const run = vi.fn(async (argv: readonly string[]) =>
    argv.includes("--version") ? VERSION : auth,
  );
  return { dws: { run, stream } as unknown as DingTalkDwsGateway, streams };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  clearDingTalkLoginSessions();
});

describe("dingtalk device login session", () => {
  it("spawns the device login through the dws seam", () => {
    const { dws, streams } = fakeDws();

    startDingTalkLogin(dws);

    expect(streams).toHaveLength(1);
    expect(streams[0].argv).toEqual(DWS_AUTH_LOGIN_ARGV);
  });

  it("reads the stderr incrementally instead of replaying it", () => {
    const { dws, streams } = fakeDws();
    const started = startDingTalkLogin(dws);

    streams[0].push("open https://login.example.test/device\n");
    const first = readDingTalkLogin(started.sessionId, started.cursor);

    expect(first).toMatchObject({ chunk: "open https://login.example.test/device\n", pending: true });
    expect(first?.phase).toBe("waiting");

    streams[0].push("code ABCD-1234\n");
    const second = readDingTalkLogin(started.sessionId, first?.cursor ?? 0);

    expect(second).toMatchObject({ chunk: "code ABCD-1234\n" });
    expect(second?.cursor).toBeGreaterThan(first?.cursor ?? 0);
  });

  it("reuses the running session instead of spawning a second process", () => {
    const { dws, streams } = fakeDws();

    const first = startDingTalkLogin(dws);
    const second = startDingTalkLogin(dws);

    expect(streams).toHaveLength(1);
    expect(second.sessionId).toBe(first.sessionId);
  });

  it("becomes signed in once the process exits and dws reports a login", async () => {
    const { dws, streams } = fakeDws(SIGNED_IN);
    const started = startDingTalkLogin(dws);

    streams[0].exit({ exitCode: 0, notFound: false });
    await settle();

    const frame = readDingTalkLogin(started.sessionId, 0);

    expect(frame).toMatchObject({ pending: false, phase: "signed-in", exitCode: 0, detail: null });
    expect(frame?.auth?.account).toMatchObject({ corpName: "示例组织", userName: "张三" });
  });

  it("reports a failure with the exit code and the stderr tail", async () => {
    const { dws, streams } = fakeDws(SIGNED_OUT);
    const started = startDingTalkLogin(dws);

    streams[0].push("error: the admin has not enabled CLI access\n");
    streams[0].exit({ exitCode: 3, notFound: false });
    await settle();

    const frame = readDingTalkLogin(started.sessionId, 0);

    expect(frame).toMatchObject({ pending: false, phase: "failed", exitCode: 3 });
    expect(frame?.detail).toContain("admin has not enabled CLI access");
  });

  it("does not call a clean exit a success when dws stays signed out", async () => {
    const { dws, streams } = fakeDws(SIGNED_OUT);
    const started = startDingTalkLogin(dws);

    streams[0].exit({ exitCode: 0, notFound: false });
    await settle();

    expect(readDingTalkLogin(started.sessionId, 0)?.phase).toBe("failed");
  });

  it("reports a missing dws instead of waiting forever", async () => {
    const { dws, streams } = fakeDws();
    const started = startDingTalkLogin(dws);

    streams[0].exit({ exitCode: null, notFound: true });
    await settle();

    expect(readDingTalkLogin(started.sessionId, 0)).toMatchObject({
      pending: false,
      phase: "failed",
      exitCode: null,
    });
  });

  it("forgets an unknown session", () => {
    expect(readDingTalkLogin(9999, 0)).toBeNull();
  });

  it("keeps a settled session only for a few reads", async () => {
    const { dws, streams } = fakeDws(SIGNED_IN);
    const started = startDingTalkLogin(dws);
    streams[0].exit({ exitCode: 0, notFound: false });
    await settle();

    for (let read = 0; read < DINGTALK_LOGIN_MAX_READS_AFTER_SETTLE; read += 1) {
      expect(readDingTalkLogin(started.sessionId, 0)).not.toBeNull();
    }

    expect(readDingTalkLogin(started.sessionId, 0)).toBeNull();
  });

  it("drops the oldest session once the store hits its bound", async () => {
    const { dws, streams } = fakeDws();
    const ids: number[] = [];

    for (let index = 0; index < DINGTALK_LOGIN_MAX_SESSIONS + 1; index += 1) {
      const started = startDingTalkLogin(dws);
      ids.push(started.sessionId);
      streams[streams.length - 1].exit({ exitCode: 0, notFound: false });
      await settle();
    }

    expect(readDingTalkLogin(ids[0], 0)).toBeNull();
    expect(readDingTalkLogin(ids[ids.length - 1], 0)).not.toBeNull();
  });

  it("cancels a pending process when its session is cleared", () => {
    const { dws, streams } = fakeDws();

    startDingTalkLogin(dws);
    clearDingTalkLoginSessions();

    expect(streams[0].cancel).toHaveBeenCalledTimes(1);
    expect(readDingTalkLogin(1, 0)).toBeNull();
  });
});

describe("dingtalk device login display", () => {
  it("picks the code and the link out of the raw stderr", () => {
    const display = selectDingTalkLoginDisplay(
      "To sign in, open https://login.example.test/device and enter the code ABCD-1234.\n",
    );

    expect(display).toEqual({
      code: "ABCD-1234",
      url: "https://login.example.test/device",
    });
  });

  it("prefers the code carried by the verification link", () => {
    const display = selectDingTalkLoginDisplay(
      "open https://login.dingtalk.com/device/verify.htm?user_code=WXYZ-9876&state=abc\n",
    );

    expect(display.code).toBe("WXYZ-9876");
    expect(display.url).toBe(
      "https://login.dingtalk.com/device/verify.htm?user_code=WXYZ-9876&state=abc",
    );
  });

  it("reads a code printed after a chinese label", () => {
    expect(selectDingTalkLoginDisplay("授权码：HJK7-2QPQ\n").code).toBe("HJK7-2QPQ");
  });

  it("does not invent a code out of ordinary prose", () => {
    expect(selectDingTalkLoginDisplay("scan the code with your app\n").code).toBeNull();
  });

  it("keeps the raw text when nothing can be picked out", () => {
    expect(selectDingTalkLoginDisplay("waiting for approval\n")).toEqual({
      code: null,
      url: null,
    });
  });
});
