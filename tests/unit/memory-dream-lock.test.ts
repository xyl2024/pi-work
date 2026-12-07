import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireMemoryDreamLock,
  isMemoryDreamLockStale,
  readMemoryDreamLock,
} from "@/lib/server/memory-dream-lock";

const created: string[] = [];

function lockPath(): string {
  const root = mkdtempSync(join(tmpdir(), "pi-work-dream-lock-"));
  created.push(root);
  return join(root, "memory", ".dream.lock");
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("memory dream lock", () => {
  it("lets exactly one run hold the lock and frees it on release", () => {
    const path = lockPath();
    const now = () => 1_000_000;
    const first = acquireMemoryDreamLock({ lockPath: path, runId: "run-1", now, deadlineMs: 60_000 });

    expect(first).not.toBeNull();
    expect(existsSync(path)).toBe(true);
    expect(acquireMemoryDreamLock({ lockPath: path, runId: "run-2", now, deadlineMs: 60_000 })).toBeNull();
    expect(readMemoryDreamLock(path)?.runId).toBe("run-1");

    first!.release();

    expect(existsSync(path)).toBe(false);
    expect(acquireMemoryDreamLock({ lockPath: path, runId: "run-2", now, deadlineMs: 60_000 })).not.toBeNull();
  });

  it("takes over a lock left behind by a crash", () => {
    const path = lockPath();
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({ pid: 999_999, runId: "dead", startedAt: 0, renewedAt: 0, deadlineAt: 900_000 })}\n`,
    );

    const held = acquireMemoryDreamLock({
      lockPath: path,
      runId: "run-2",
      now: () => 1_000_000,
      deadlineMs: 60_000,
      pidAlive: () => false,
    });

    expect(held?.record.runId).toBe("run-2");
    expect(readMemoryDreamLock(path)?.runId).toBe("run-2");
  });

  it("treats a live holder whose deadline passed as stale, and a live fresh holder as held", () => {
    const record = { pid: 42, runId: "run-1", startedAt: 0, renewedAt: 500, deadlineAt: 2_000 };
    const alive = () => true;

    expect(isMemoryDreamLockStale(record, 1_500, { pidAlive: alive })).toBe(false);
    expect(isMemoryDreamLockStale(record, 2_000, { pidAlive: alive })).toBe(true);
    expect(isMemoryDreamLockStale(record, 1_500, { pidAlive: () => false })).toBe(true);
    expect(isMemoryDreamLockStale({ ...record, deadlineAt: 10_000 }, 100_000, { pidAlive: alive })).toBe(true);
  });

  it("reclaims a corrupt lock file instead of waiting forever", () => {
    const path = lockPath();
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "not json");

    const held = acquireMemoryDreamLock({ lockPath: path, runId: "run-3", now: () => 5_000, deadlineMs: 60_000 });

    expect(held).not.toBeNull();
    expect(readFileSync(path, "utf8")).toContain("run-3");
  });

  it("does not free a lock that now belongs to another run", () => {
    const path = lockPath();
    const own = acquireMemoryDreamLock({ lockPath: path, runId: "run-1", now: () => 1_000, deadlineMs: 60_000 })!;
    writeLockFile(path, "run-2");

    own.release();

    expect(readMemoryDreamLock(path)?.runId).toBe("run-2");
  });
});

function writeLockFile(path: string, runId: string): void {
  writeFileSync(
    path,
    `${JSON.stringify({ pid: 1, runId, startedAt: 2_000, renewedAt: 2_000, deadlineAt: 10_000_000 })}\n`,
  );
}
