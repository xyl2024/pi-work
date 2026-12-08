import { describe, expect, it } from "vitest";
import {
  DEFAULT_MEMORY_DREAM_CRON,
  memoryDreamCronAccepted,
  nextMemoryDreamAt,
  type MemoryDreamSchedule,
} from "@/lib/shared/memory-dream-schedule";

const ZONE = "UTC";

function schedule(overrides: Partial<MemoryDreamSchedule> = {}): MemoryDreamSchedule {
  return { enabled: true, rhythm: "scheduled", cron: "0 4 * * 0", ...overrides };
}

describe("memory dream schedule", () => {
  it("defaults to one dream a week", () => {
    expect(DEFAULT_MEMORY_DREAM_CRON).toBe("0 4 * * 0");
  });

  it("arms the next weekly slot strictly after now", () => {
    const next = nextMemoryDreamAt(schedule(), new Date("2026-03-02T05:00:00Z"), ZONE);

    expect(next?.toISOString()).toBe("2026-03-08T04:00:00.000Z");
  });

  it("ignores a passed trigger point instead of returning it", () => {
    const next = nextMemoryDreamAt(schedule(), new Date("2026-03-08T04:00:01Z"), ZONE);

    expect(next?.toISOString()).toBe("2026-03-15T04:00:00.000Z");
  });

  it("reads the cron in the given timezone", () => {
    const next = nextMemoryDreamAt(
      schedule({ cron: "0 9 * * *" }),
      new Date("2026-03-02T00:30:00Z"),
      "Asia/Shanghai",
    );

    expect(next?.toISOString()).toBe("2026-03-02T01:00:00.000Z");
  });

  it("schedules nothing when the rhythm is off or manual", () => {
    expect(nextMemoryDreamAt(schedule({ rhythm: "off" }), new Date("2026-03-02T05:00:00Z"), ZONE)).toBeNull();
    expect(nextMemoryDreamAt(schedule({ rhythm: "manual" }), new Date("2026-03-02T05:00:00Z"), ZONE)).toBeNull();
  });

  it("schedules nothing when memory is off", () => {
    expect(nextMemoryDreamAt(schedule({ enabled: false }), new Date("2026-03-02T05:00:00Z"), ZONE)).toBeNull();
  });

  it("schedules nothing when the cron cannot be parsed", () => {
    expect(nextMemoryDreamAt(schedule({ cron: "every other tuesday" }), new Date("2026-03-02T05:00:00Z"), ZONE)).toBeNull();
  });

  it("accepts a parseable cron and rejects garbage", () => {
    expect(memoryDreamCronAccepted("0 4 * * 0", ZONE)).toBe(true);
    expect(memoryDreamCronAccepted("*/15 * * * *", ZONE)).toBe(true);
    expect(memoryDreamCronAccepted("", ZONE)).toBe(false);
    expect(memoryDreamCronAccepted("every other tuesday", ZONE)).toBe(false);
  });
});
