import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";

const created: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-work-sandbox-policy-"));
  created.push(dir);
  return dir;
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("sandbox policy resolution", () => {
  it("gives read-only mode no writable root at all", () => {
    const cwd = tempDir();
    const resolved = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, cwd);

    expect(resolved.mode).toBe("read-only");
    expect(resolved.approval).toBe("ask");
    expect(resolved.writableRoots).toEqual({ kind: "none" });
  });

  it("lets workspace-write write the session cwd and the system temp directory", () => {
    const cwd = tempDir();
    const resolved = resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd);

    expect(resolved.writableRoots).toEqual({
      kind: "within",
      roots: [realpathSync(cwd), realpathSync(tmpdir())],
    });
  });

  it("still writes the temp directory when a session has no cwd", () => {
    expect(resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, null).writableRoots).toEqual({
      kind: "within",
      roots: [realpathSync(tmpdir())],
    });
  });

  it("resolves a symlinked cwd to the directory it points at", () => {
    const target = tempDir();
    const linkParent = tempDir();
    const link = join(linkParent, "project-link");
    symlinkSync(target, link);

    const resolved = resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, link);

    expect(resolved.writableRoots).toEqual({
      kind: "within",
      roots: [realpathSync(target), realpathSync(tmpdir())],
    });
  });

  it("does not repeat a cwd that already is the temp directory", () => {
    const nested = join(tempDir(), "project");
    mkdirSync(nested);

    expect(resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, nested).writableRoots).toEqual({
      kind: "within",
      roots: [realpathSync(nested), realpathSync(tmpdir())],
    });

    expect(resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, tmpdir()).writableRoots).toEqual({
      kind: "within",
      roots: [realpathSync(tmpdir())],
    });
  });

  it("leaves full access without any file restriction", () => {
    const resolved = resolveSandboxPolicy({ mode: "full-access", approval: "never" }, tempDir());

    expect(resolved.mode).toBe("full-access");
    expect(resolved.approval).toBe("never");
    expect(resolved.writableRoots).toEqual({ kind: "anywhere" });
  });

  it("keeps an approval policy independent of the mode", () => {
    expect(resolveSandboxPolicy({ mode: "full-access", approval: "ask" }, null).approval).toBe("ask");
    expect(resolveSandboxPolicy({ mode: "read-only", approval: "never" }, null).approval).toBe("never");
  });
});
