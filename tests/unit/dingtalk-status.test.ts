import { describe, expect, it, vi } from "vitest";
import { createDingTalkDwsRunner, type DingTalkDwsRunner } from "@/lib/server/dingtalk/dws";
import { DWS_AUTH_STATUS_ARGV, readDingTalkAuthStatus } from "@/lib/server/dingtalk/status";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";

function runner(output: DingTalkDwsOutput): DingTalkDwsRunner & { run: ReturnType<typeof vi.fn> } {
  return { run: vi.fn(async () => output) };
}

describe("dingtalk auth status reads through the dws seam", () => {
  it("asks dws for the read-only snapshot", async () => {
    const dws = runner({ exitCode: 0, stdout: "{}", stderr: "", notFound: false });

    await readDingTalkAuthStatus(dws);

    expect(dws.run).toHaveBeenCalledWith(DWS_AUTH_STATUS_ARGV);
  });

  it("reports a signed-in snapshot without spawning anything else", async () => {
    const dws = runner({
      exitCode: 0,
      stdout: JSON.stringify({ authenticated: true, corp_name: "示例组织", user_name: "张三" }),
      stderr: "",
      notFound: false,
    });

    const status = await readDingTalkAuthStatus(dws);

    expect(status.phase).toBe("signed-in");
    expect(dws.run).toHaveBeenCalledTimes(1);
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
