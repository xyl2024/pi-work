import { nextMemoryDreamAt, type MemoryDreamSchedule } from "@/lib/shared/memory-dream-schedule";
import { createLogger } from "./logger";

const log = createLogger("memory/dream-scheduler");

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export interface MemoryDreamSchedulerDeps {
  readSchedule: () => MemoryDreamSchedule;
  timezone: () => string;
  now: () => number;
  startDream: () => unknown;
  setTimer: (fn: () => void, delayMs: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export interface MemoryDreamScheduler {
  ensure(): void;
  reschedule(): void;
  stop(): void;
  nextRunAt(): number | null;
}

export function createMemoryDreamScheduler(deps: MemoryDreamSchedulerDeps): MemoryDreamScheduler {
  let timer: unknown = null;
  let dueAt: number | null = null;

  function clear(): void {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    dueAt = null;
  }

  function arm(next: Date): void {
    dueAt = next.getTime();
    const delay = Math.max(0, dueAt - deps.now());
    timer = deps.setTimer(tick, Math.min(delay, MAX_TIMEOUT_MS));
  }

  function tick(): void {
    timer = null;
    const now = deps.now();
    if (dueAt !== null && now < dueAt) {
      arm(new Date(dueAt));
      return;
    }
    dueAt = null;
    const next = nextMemoryDreamAt(deps.readSchedule(), new Date(now), deps.timezone());
    if (next === null) {
      log.info("memory dreaming stopped firing: nothing scheduled");
      return;
    }
    arm(next);
    log.info("memory dream firing", { nextRunAt: next.toISOString() });
    deps.startDream();
  }

  function ensure(): void {
    if (timer !== null) return;
    const next = nextMemoryDreamAt(deps.readSchedule(), new Date(deps.now()), deps.timezone());
    if (next === null) return;
    arm(next);
  }

  return {
    ensure,
    reschedule() {
      clear();
      ensure();
    },
    stop: clear,
    nextRunAt: () => dueAt,
  };
}
