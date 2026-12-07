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

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the dreaming sandbox", () => {
  it("writes only inside the dream work directory", () => {
    const workDir = tempDir("pi-work-dream-work-");
    const memoryDir = tempDir("pi-work-dream-memory-");
    const notesDir = join(memoryDir, "notes");
    mkdirSync(notesDir, { recursive: true });

    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ workDir, notesDir, sessionDirs: [] }),
      workDir,
    );

    expect(() => assertWritable(policy, join(workDir, "plan.json"))).not.toThrow();
  });

  it("refuses to write the notes directory and the session transcripts", () => {
    const workDir = tempDir("pi-work-dream-work-");
    const memoryDir = tempDir("pi-work-dream-memory-");
    const notesDir = join(memoryDir, "notes");
    const sessionDir = tempDir("pi-work-dream-sessions-");
    mkdirSync(notesDir, { recursive: true });

    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ workDir, notesDir, sessionDirs: [sessionDir] }),
      workDir,
    );

    expect(() => assertWritable(policy, join(notesDir, "bottleneck.md"))).toThrow(SandboxDeniedError);
    expect(() => assertWritable(policy, join(sessionDir, "a.jsonl"))).toThrow(SandboxDeniedError);
    expect(() => assertWritable(policy, join(memoryDir, "dreams", "x.md"))).toThrow(SandboxDeniedError);
  });

  it("keeps the dream policy unattended and out of full access", () => {
    const workDir = tempDir("pi-work-dream-work-");
    const memoryDir = tempDir("pi-work-dream-memory-");
    const policy = resolveSandboxPolicy(
      writeMemoryDreamSandboxPolicy({ workDir, notesDir: join(memoryDir, "notes"), sessionDirs: [] }),
      workDir,
    );

    expect(policy.mode).toBe("workspace-write");
    expect(policy.approval).toBe("never");
    expect(policy.writableRoots).toEqual({ kind: "within", roots: [workDir] });
  });
});
