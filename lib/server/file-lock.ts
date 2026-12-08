import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export type LockFileCreated = "created" | "exists";

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readLockFile<T>(lockPath: string, parse: (value: unknown) => T | null): T | null {
  try {
    return parse(JSON.parse(readFileSync(lockPath, "utf8")));
  } catch {
    return null;
  }
}

function writeToFreshDescriptor(lockPath: string, record: unknown, flags: string): void {
  const fd = openSync(lockPath, flags, 0o600);
  try {
    writeSync(fd, `${JSON.stringify(record)}\n`);
  } finally {
    closeSync(fd);
  }
}

export function createLockFile(lockPath: string, record: unknown): LockFileCreated {
  mkdirSync(dirname(lockPath), { recursive: true });
  try {
    writeToFreshDescriptor(lockPath, record, "wx");
    return "created";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return "exists";
  }
}

export function writeLockFile(lockPath: string, record: unknown): void {
  mkdirSync(dirname(lockPath), { recursive: true });
  writeToFreshDescriptor(lockPath, record, "w");
}

export function removeLockFile(lockPath: string): boolean {
  try {
    unlinkSync(lockPath);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}
