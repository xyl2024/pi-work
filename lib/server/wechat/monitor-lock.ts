import { existsSync } from "fs";
import { createLogger } from "@/lib/server/logger";
import { dataPath } from "@/lib/server/data-dir";
import { createLockFile, pidAlive, readLockFile, removeLockFile, writeLockFile } from "@/lib/server/file-lock";

const log = createLogger("wechat/monitor-lock");

const LOCK_PATH = dataPath("wechat-monitor.lock");
const STALE_RENEW_MS = 90_000;
const RENEW_INTERVAL_MS = 30_000;

type LockRecord = {
  pid: number;
  startedAt: number;
  renewedAt: number;
};

let held = false;
let exiting = false;
let startedAt = 0;
let renewTimer: ReturnType<typeof setInterval> | null = null;

function isLockRecord(value: unknown): value is LockRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<LockRecord>;
  return (
    typeof record.pid === "number" &&
    typeof record.startedAt === "number" &&
    typeof record.renewedAt === "number"
  );
}

function readLock(): LockRecord | null {
  return readLockFile(LOCK_PATH, (value) => (isLockRecord(value) ? value : null));
}

function holdsFreshLock(record: LockRecord | null): boolean {
  return record !== null && pidAlive(record.pid) && Date.now() - record.renewedAt < STALE_RENEW_MS;
}

function claimLock(): boolean {
  const record: LockRecord = {
    pid: process.pid,
    startedAt: Date.now(),
    renewedAt: Date.now(),
  };

  if (createLockFile(LOCK_PATH, record) === "created") return true;

  const existing = readLock();
  if (!existing) {
    log.warn("wechat monitor lock corrupt/empty, reclaiming", { pid: process.pid });
    try {
      writeLockFile(LOCK_PATH, record);
      return true;
    } catch (err) {
      log.warn("failed to reclaim wechat monitor lock", { error: String(err) });
      return false;
    }
  }
  if (existing.pid === process.pid) return true;
  if (holdsFreshLock(existing)) return false;

  removeLockFile(LOCK_PATH);
  if (holdsFreshLock(readLock())) return false;

  try {
    return createLockFile(LOCK_PATH, record) === "created";
  } catch (err) {
    log.warn("failed to reclaim wechat monitor lock", { error: String(err) });
    return false;
  }
}

function installExitHooks(): void {
  const release = () => {
    if (!held || exiting) return;
    exiting = true;
    if (renewTimer) {
      clearInterval(renewTimer);
      renewTimer = null;
    }
    if (!existsSync(LOCK_PATH)) return;
    try {
      const cur = readLock();
      if (cur && cur.pid === process.pid) removeLockFile(LOCK_PATH);
    } catch (err) {
      log.warn("failed to remove lock file on exit", { error: String(err) });
    }
  };
  process.on("exit", release);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(sig, () => {
      release();
      const code = sig === "SIGINT" ? 130 : sig === "SIGTERM" ? 143 : 129;
      process.exit(code);
    });
  }
}

export function tryBecomeMonitorHost(): boolean {
  if (held) return true;
  if (exiting) return false;

  let claimed = false;
  try {
    claimed = claimLock();
  } catch (err) {
    log.warn("failed to claim wechat monitor lock", { error: String(err) });
    return false;
  }
  if (!claimed) {
    log.debug("another process holds the wechat monitor lock");
    return false;
  }

  held = true;
  startedAt = Date.now();
  installExitHooks();
  renewTimer = setInterval(() => {
    if (!held) return;
    try {
      writeLockFile(LOCK_PATH, { pid: process.pid, startedAt, renewedAt: Date.now() });
    } catch (err) {
      log.warn("failed to renew wechat monitor lock", { error: String(err) });
    }
  }, RENEW_INTERVAL_MS);
  if (typeof renewTimer.unref === "function") renewTimer.unref();
  log.info("acquired wechat monitor lock", { pid: process.pid });
  return true;
}