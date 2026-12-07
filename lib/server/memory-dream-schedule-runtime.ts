import { readConfig } from "./config";
import { getMemoryDreamManager } from "./memory-dream-runtime";
import { createMemoryDreamScheduler, type MemoryDreamScheduler } from "./memory-dream-scheduler";
import { nextMemoryDreamAt, type MemoryDreamSchedule } from "@/lib/shared/memory-dream-schedule";

declare global {
  var __piMemoryDreamScheduler: MemoryDreamScheduler | undefined;
}

export function serverTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function currentMemoryDreamSchedule(): MemoryDreamSchedule {
  const { memory } = readConfig();
  return { enabled: memory.enabled, rhythm: memory.rhythm, cron: memory.cron };
}

export function memoryDreamScheduler(): MemoryDreamScheduler {
  globalThis.__piMemoryDreamScheduler ??= createMemoryDreamScheduler({
    readSchedule: currentMemoryDreamSchedule,
    timezone: serverTimezone,
    now: Date.now,
    startDream: () => getMemoryDreamManager().start(),
    setTimer: (fn, delayMs) => {
      const timer = setTimeout(fn, delayMs);
      timer.unref();
      return timer;
    },
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
  return globalThis.__piMemoryDreamScheduler;
}

export function startMemoryDreamSchedule(): void {
  memoryDreamScheduler().ensure();
}

export function rescheduleMemoryDreams(): void {
  memoryDreamScheduler().reschedule();
}

export function nextMemoryDreamStart(): Date | null {
  return nextMemoryDreamAt(currentMemoryDreamSchedule(), new Date(), serverTimezone());
}
