import { describe, expect, it } from "vitest";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { bwrapArgv } from "@/lib/server/sandbox/bwrap";
import { seatbeltArgv, seatbeltProfile } from "@/lib/server/sandbox/seatbelt";

const SHELL = { command: "/bin/bash", args: ["-c", "echo hi"] };
const created: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-work-sandbox-profile-"));
  created.push(dir);
  return dir;
}

function cleanup(): void {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
}

describe("bubblewrap argv", () => {
  it("mounts everything read-only and keeps the shell invocation intact in read-only mode", () => {
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, tempDir());

    const argv = bwrapArgv("/usr/bin/bwrap", SHELL, policy);
    cleanup();

    expect(argv.command).toBe("/usr/bin/bwrap");
    expect(argv.args.slice(0, 7)).toEqual(["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"]);
    expect(argv.args).not.toContain("--bind");
    expect(argv.args.slice(-4)).toEqual(["--", "/bin/bash", "-c", "echo hi"]);
    expect(argv.enforcement).toBe("full");
  });

  it("binds the session cwd and the temp directory writable in workspace-write mode", () => {
    const cwd = tempDir();
    const policy = resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd);

    const argv = bwrapArgv("/usr/bin/bwrap", SHELL, policy);

    expect(argv.args.join(" ")).toContain(`--bind ${realpathSync(cwd)} ${realpathSync(cwd)}`);
    expect(argv.args.join(" ")).toContain(`--bind ${realpathSync(tmpdir())} ${realpathSync(tmpdir())}`);
    cleanup();
  });
});

describe("seatbelt profile", () => {
  it("denies every write and allows none when only reading is permitted", () => {
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, tempDir());

    const profile = seatbeltProfile(policy);
    cleanup();

    expect(profile).toContain("(deny file-write*)");
    expect(profile).not.toContain("(allow file-write* ");
    expect(profile).toContain('(literal "/dev/null")');
  });

  it("allows writes under each writable root in workspace-write mode", () => {
    const cwd = tempDir();

    const profile = seatbeltProfile(resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd));

    expect(profile).toContain(
      `(allow file-write* (subpath ${JSON.stringify(realpathSync(cwd))}) (subpath ${JSON.stringify(realpathSync(tmpdir()))})`,
    );
    cleanup();
  });

  it("runs the shell with the profile as its only option", () => {
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, tempDir());

    const argv = seatbeltArgv("/usr/bin/sandbox-exec", SHELL, policy);
    cleanup();

    expect(argv.command).toBe("/usr/bin/sandbox-exec");
    expect(argv.args.slice(0, 2)).toEqual(["-p", seatbeltProfile(policy)]);
    expect(argv.args.slice(2)).toEqual(["/bin/bash", "-c", "echo hi"]);
  });
});
