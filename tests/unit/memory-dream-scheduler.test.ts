import { describe, expect, it } from "vitest";
import { createMemoryDreamScheduler } from "@/lib/server/memory-dream-scheduler";
import type { MemoryDreamSchedule } from "@/lib/shared/memory-dream-schedule";

const ZONE = "UTC";
const MONDAY = Date.parse("2026-03-02T05:00:00Z");
const NEXT_SUNDAY = Date.parse("2026-03-08T04:00:00Z");
const SUNDAY_AFTER = Date.parse("2026-03-15T04:00:00Z");

function fakeClock(start: number) {
  let now = start;
  const timers: { at: number; fn: () => void; cancelled: boolean }[] = [];
  return {
    now: () => now,
    setTimer: (fn: () => void, delayMs: number) => {
      const timer = { at: now + delayMs, fn, cancelled: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle: unknown) => {
      (handle as { cancelled: boolean }).cancelled = true;
    },
    pending: () => timers.filter((timer) => !timer.cancelled),
    advanceTo: (target: number) => {
      for (;;) {
        const due = timers
          .filter((timer) => !timer.cancelled && timer.at <= target)
          .sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        due.cancelled = true;
        now = due.at;
        due.fn();
      }
      now = Math.max(now, target);
    },
  };
}

function harness(initial: MemoryDreamSchedule) {
  const clock = fakeClock(MONDAY);
  const started: number[] = [];
  let schedule = initial;
  const scheduler = createMemoryDreamScheduler({
    readSchedule: () => schedule,
    timezone: () => ZONE,
    now: clock.now,
    startDream: () => {
      started.push(clock.now());
      return null;
    },
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return {
    scheduler,
    clock,
    started,
    use(next: MemoryDreamSchedule) {
      schedule = next;
      scheduler.reschedule();
    },
  };
}

function scheduled(overrides: Partial<MemoryDreamSchedule> = {}): MemoryDreamSchedule {
  return { enabled: true, rhythm: "scheduled", cron: "0 4 * * 0", ...overrides };
}

describe("memory dream scheduler", () => {
  it("arms nothing while the rhythm is manual", () => {
    const { scheduler, clock, started } = harness(scheduled({ rhythm: "manual" }));

    scheduler.ensure();
    clock.advanceTo(SUNDAY_AFTER);

    expect(scheduler.nextRunAt()).toBeNull();
    expect(clock.pending()).toHaveLength(0);
    expect(started).toEqual([]);
  });

  it("arms nothing when memory is off", () => {
    const { scheduler, clock, started } = harness(scheduled({ enabled: false }));

    scheduler.ensure();
    clock.advanceTo(SUNDAY_AFTER);

    expect(scheduler.nextRunAt()).toBeNull();
    expect(started).toEqual([]);
  });

  it("dreams once at the armed point and arms the one after it", () => {
    const { scheduler, clock, started } = harness(scheduled());

    scheduler.ensure();
    expect(scheduler.nextRunAt()).toBe(NEXT_SUNDAY);

    clock.advanceTo(NEXT_SUNDAY);

    expect(started).toEqual([NEXT_SUNDAY]);
    expect(scheduler.nextRunAt()).toBe(SUNDAY_AFTER);
  });

  it("skips trigger points missed while it was not running", () => {
    const { scheduler, clock, started } = harness(scheduled());

    clock.advanceTo(Date.parse("2026-03-25T12:00:00Z"));
    scheduler.ensure();

    expect(started).toEqual([]);
    expect(scheduler.nextRunAt()).toBe(Date.parse("2026-03-29T04:00:00Z"));
  });

  it("runs once after being turned back on, not once per missed point", () => {
    const { scheduler, clock, started, use } = harness(scheduled());
    scheduler.ensure();
    use(scheduled({ rhythm: "off" }));
    clock.advanceTo(Date.parse("2026-06-10T00:00:00Z"));

    use(scheduled());
    expect(scheduler.nextRunAt()).toBe(Date.parse("2026-06-14T04:00:00Z"));

    clock.advanceTo(Date.parse("2026-06-15T00:00:00Z"));

    expect(started).toEqual([Date.parse("2026-06-14T04:00:00Z")]);
    expect(scheduler.nextRunAt()).toBe(Date.parse("2026-06-21T04:00:00Z"));
  });

  it("stops firing after the rhythm turns off", () => {
    const { scheduler, clock, started, use } = harness(scheduled());
    scheduler.ensure();
    use(scheduled({ rhythm: "off" }));
    clock.advanceTo(NEXT_SUNDAY);

    expect(started).toEqual([]);
    expect(scheduler.nextRunAt()).toBeNull();
  });

  it("keeps one timer when ensure is called twice", () => {
    const { scheduler, clock } = harness(scheduled());

    scheduler.ensure();
    scheduler.ensure();

    expect(clock.pending()).toHaveLength(1);
  });
});
