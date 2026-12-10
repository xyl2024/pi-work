import { describe, expect, it, vi } from "vitest";
import { createDingTalkDwsRunner, type DingTalkDwsRunner } from "@/lib/server/dingtalk/dws";
import {
  DWS_AUTH_STATUS_ARGV,
  DWS_VERSION_ARGV,
  readDingTalkAuthStatus,
} from "@/lib/server/dingtalk/status";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";

function runner(output: DingTalkDwsOutput): DingTalkDwsRunner & { run: ReturnType<typeof vi.fn> } {
  return { run: vi.fn(async () => output) };
}

function runnerByArgv(
  answers: { auth: DingTalkDwsOutput; version: DingTalkDwsOutput },
): DingTalkDwsRunner & { run: ReturnType<typeof vi.fn> } {
  return {
    run: vi.fn(async (argv: readonly string[]) =>
      argv[0] === "auth" ? answers.auth : answers.version,
    ),
  };
}

const SIGNED_IN: DingTalkDwsOutput = {
  exitCode: 0,
  stdout: JSON.stringify({ authenticated: true, corp_name: "示例组织", user_name: "张三" }),
  stderr: "",
  notFound: false,
};

describe("dingtalk auth status reads through the dws seam", () => {
  it("asks dws for the read-only snapshot", async () => {
    const dws = runner({ exitCode: 0, stdout: "{}", stderr: "", notFound: false });

    await readDingTalkAuthStatus(dws);

    expect(dws.run).toHaveBeenCalledWith(DWS_AUTH_STATUS_ARGV);
  });

  it("reports a signed-in snapshot", async () => {
    const dws = runnerByArgv({ auth: SIGNED_IN, version: { ...SIGNED_IN, stdout: "dws 1.0.72" } });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("signed-in");
  });

  it("asks the same runner for the dws version after reading the state", async () => {
    const dws = runnerByArgv({ auth: SIGNED_IN, version: { ...SIGNED_IN, stdout: "dws 1.0.72" } });

    const status = await readDingTalkAuthStatus(dws);

    expect(dws.run.mock.calls.map((call) => call[0])).toEqual([
      DWS_AUTH_STATUS_ARGV,
      DWS_VERSION_ARGV,
    ]);
    expect(status.version).toEqual({ current: "1.0.72", required: "0.2.14", outdated: false });
  });

  it("flags an old dws without touching the login state", async () => {
    const dws = runnerByArgv({ auth: SIGNED_IN, version: { ...SIGNED_IN, stdout: "dws 0.2.1" } });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("signed-in");
    expect(status.version.outdated).toBe(true);
  });

  it("skips the version probe when dws is not on the path", async () => {
    const dws = runner({ exitCode: null, stdout: "", stderr: "", notFound: true });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("not-installed");
    expect(status.version.current).toBe(null);
    expect(dws.run).toHaveBeenCalledTimes(1);
  });

  it("keeps a broken version probe out of the way", async () => {
    const dws = runnerByArgv({
      auth: SIGNED_IN,
      version: { exitCode: 1, stdout: "", stderr: "unknown flag: --version", notFound: false },
    });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("signed-in");
    expect(status.version).toEqual({ current: null, required: "0.2.14", outdated: false });
  });

  it("reports a missing binary as not installed", async () => {
    const dws = runner({ exitCode: null, stdout: "", stderr: "", notFound: true });

    expect((await readDingTalkAuthStatus(dws)).phase).toBe("not-installed");
  });

  it("reports an unusable answer as unreadable with the raw stderr", async () => {
    const dws = runner({ exitCode: 3, stdout: "", stderr: "unknown flag: --readonly", notFound: false });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("unreadable");
    expect(status.detail).toContain("unknown flag: --readonly");
  });
});

describe("dingtalk dws runner", () => {
  it("folds a missing binary into notFound instead of throwing", async () => {
    const dws = createDingTalkDwsRunner("dws-not-on-this-path");

    const result = await dws.run(["version"]);

    expect(result).toEqual({ exitCode: null, stdout: "", stderr: "", notFound: true });
  });
});
