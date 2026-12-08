import { MEMORY_DREAM_STALE_RENEW_MS } from "@/lib/shared/memory-dream";
import { createLockFile, pidAlive as defaultPidAlive, readLockFile, removeLockFile, writeLockFile } from "./file-lock";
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
  return readLockFile(lockPath, (value) => (isRecord(value) ? value : null));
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

export function acquireMemoryDreamLock(input: AcquireMemoryDreamLockInput): MemoryDreamLockHandle | null {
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

  if (createLockFile(input.lockPath, record) === "exists") {
    const existing = readMemoryDreamLock(input.lockPath);
    if (existing !== null && !isMemoryDreamLockStale(existing, startedAt, staleOptions)) return null;
    log.warn("reclaiming a stale memory dream lock", { lockPath: input.lockPath, existing });
    removeLockFile(input.lockPath);
    if (createLockFile(input.lockPath, record) === "exists") {
      const after = readMemoryDreamLock(input.lockPath);
      if (after !== null && !isMemoryDreamLockStale(after, startedAt, staleOptions)) return null;
      writeLockFile(input.lockPath, record);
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
        writeLockFile(input.lockPath, record);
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
        removeLockFile(input.lockPath);
      } catch (error) {
        log.warn("failed to release the memory dream lock", { error: String(error) });
      }
    },
  };
}
