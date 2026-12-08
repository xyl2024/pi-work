import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import { assertWritable, SandboxDeniedError } from "@/lib/server/sandbox/fs";
import { writeMemoryDreamSandboxPolicy } from "@/lib/server/memory-dream-sandbox";

const created: string[] = [];

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  created.push(dir);
  return dir;
}

function memoryRoot(): string {
  const memoryDir = tempDir("pi-work-dream-memory-");
  mkdirSync(join(memoryDir, "notes"), { recursive: true });
  return memoryDir;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the dreaming sandbox", () => {
  it("writes notes, the archive and the dream records", () => {
    const memoryDir = memoryRoot();
    const workDir = join(memoryDir, "dreams", "run-1");
    mkdirSync(workDir, { recursive: true });
    mkdirSync(join(memoryDir, "notes", "_archive"), { recursive: true });

    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ memoryDir, lockPath: join(memoryDir, ".dream.lock"), sessionDirs: [] }),
      workDir,
    );

    expect(() => assertWritable(policy, join(memoryDir, "notes", "bottleneck.md"))).not.toThrow();
    expect(() => assertWritable(policy, join(memoryDir, "notes", "_archive", "old.md"))).not.toThrow();
    expect(() => assertWritable(policy, join(workDir, "changes.json"))).not.toThrow();
  });

  it("refuses the session transcripts, the lock and everything outside the memory directory", () => {
    const memoryDir = memoryRoot();
    const sessionDir = tempDir("pi-work-dream-sessions-");
    const outside = tempDir("pi-work-dream-outside-");
    const workDir = join(memoryDir, "dreams", "run-1");

    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ memoryDir, lockPath: join(memoryDir, ".dream.lock"), sessionDirs: [sessionDir] }),
      workDir,
    );

    expect(() => assertWritable(policy, join(sessionDir, "a.jsonl"))).toThrow(SandboxDeniedError);
    expect(() => assertWritable(policy, join(memoryDir, ".dream.lock"))).toThrow(SandboxDeniedError);
    expect(() => assertWritable(policy, join(memoryDir, "legacy.md"))).toThrow(SandboxDeniedError);
    expect(() => assertWritable(policy, join(outside, "notes.md"))).toThrow(SandboxDeniedError);
  });

  it("keeps the dream policy unattended and out of full access", () => {
    const memoryDir = memoryRoot();
    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ memoryDir, lockPath: join(memoryDir, ".dream.lock"), sessionDirs: [] }),
      join(memoryDir, "dreams", "run-1"),
    );

    expect(policy.mode).toBe("workspace-write");
    expect(policy.approval).toBe("never");
    expect(policy.writableRoots).toEqual({
      kind: "within",
      roots: [join(memoryDir, "notes"), join(memoryDir, "notes", "_archive"), join(memoryDir, "dreams")],
    });
  });
});
