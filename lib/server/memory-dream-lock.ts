import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { MEMORY_DREAM_STALE_RENEW_MS } from "@/lib/shared/memory-dream";
import { createLogger } from "./logger";

const log = createLogger("memory/dream-lock");

export interface MemoryDreamLockRecord {
  pid: number;
  runId: string;
  startedAt: number;
  renewedAt: number;
  deadlineAt: number;
}

export interface MemoryDreamLockHandle {
  record: MemoryDreamLockRecord;
  renew(): void;
  release(): void;
}

export interface AcquireMemoryDreamLockInput {
  lockPath: string;
  runId: string;
  now: () => number;
  deadlineMs: number;
  pid?: number;
  pidAlive?: (pid: number) => boolean;
  staleRenewMs?: number;
}

function defaultPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function isRecord(value: unknown): value is MemoryDreamLockRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.pid === "number" &&
    typeof record.runId === "string" &&
    typeof record.startedAt === "number" &&
    typeof record.renewedAt === "number" &&
    typeof record.deadlineAt === "number"
  );
}

export function readMemoryDreamLock(lockPath: string): MemoryDreamLockRecord | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function isMemoryDreamLockStale(
  record: MemoryDreamLockRecord,
  nowMs: number,
  options: { pidAlive?: (pid: number) => boolean; staleRenewMs?: number } = {},
): boolean {
  const pidAlive = options.pidAlive ?? defaultPidAlive;
  const staleRenewMs = options.staleRenewMs ?? MEMORY_DREAM_STALE_RENEW_MS;
  if (nowMs >= record.deadlineAt) return true;
  if (!pidAlive(record.pid)) return true;
  return nowMs - record.renewedAt > staleRenewMs;
}

function writeLock(lockPath: string, record: MemoryDreamLockRecord): void {
  const fd = openSync(lockPath, "w", 0o600);
  try {
    writeSync(fd, `${JSON.stringify(record)}\n`);
  } finally {
    closeSync(fd);
  }
}

function createLock(lockPath: string, record: MemoryDreamLockRecord): boolean {
  try {
    const fd = openSync(lockPath, "wx", 0o600);
    try {
      writeSync(fd, `${JSON.stringify(record)}\n`);
    } finally {
      closeSync(fd);
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return false;
  }
}

export function acquireMemoryDreamLock(input: AcquireMemoryDreamLockInput): MemoryDreamLockHandle | null {
  mkdirSync(dirname(input.lockPath), { recursive: true });
  const startedAt = input.now();
  const record: MemoryDreamLockRecord = {
    pid: input.pid ?? process.pid,
    runId: input.runId,
    startedAt,
    renewedAt: startedAt,
    deadlineAt: startedAt + input.deadlineMs,
  };
  const staleOptions = {
    ...(input.pidAlive ? { pidAlive: input.pidAlive } : {}),
    ...(input.staleRenewMs !== undefined ? { staleRenewMs: input.staleRenewMs } : {}),
  };

  if (!createLock(input.lockPath, record)) {
    const existing = readMemoryDreamLock(input.lockPath);
    if (existing !== null && !isMemoryDreamLockStale(existing, startedAt, staleOptions)) return null;
    log.warn("reclaiming a stale memory dream lock", { lockPath: input.lockPath, existing });
    try {
      unlinkSync(input.lockPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        log.warn("failed to remove the stale memory dream lock", { error: String(error) });
      }
    }
    if (!createLock(input.lockPath, record)) {
      const after = readMemoryDreamLock(input.lockPath);
      if (after !== null && !isMemoryDreamLockStale(after, startedAt, staleOptions)) return null;
      writeLock(input.lockPath, record);
    }
  }

  let released = false;
  return {
    record,
    renew() {
      if (released) return;
      const holder = readMemoryDreamLock(input.lockPath);
      if (holder?.runId !== record.runId) return;
      record.renewedAt = input.now();
      try {
        writeLock(input.lockPath, record);
      } catch (error) {
        log.warn("failed to renew the memory dream lock", { error: String(error) });
      }
    },
    release() {
      if (released) return;
      released = true;
      const holder = readMemoryDreamLock(input.lockPath);
      if (holder?.runId !== record.runId) return;
      try {
        unlinkSync(input.lockPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          log.warn("failed to release the memory dream lock", { error: String(error) });
        }
      }
    },
  };
}
