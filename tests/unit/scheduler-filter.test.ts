import { describe, expect, it } from "vitest";
import {
  countSchedulerTasks,
  filterSchedulerTasks,
  isSchedulerErrorStatus,
  schedulerListState,
  schedulerSelectedAfterDelete,
  schedulerVisibleIds,
} from "@/lib/shared/scheduler-filter";
import { selectMainViewListPhase } from "@/lib/shared/main-view-list-state";
import type { ScheduledTask, TaskRunStatus } from "@/lib/shared/scheduler";

function makeTask(overrides: Partial<ScheduledTask> & { id: string }): ScheduledTask {
  return {
    name: overrides.id,
    cron: "0 8 * * *",
    cwd: "/repo",
    prompt: "",
    enabled: true,
    provider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: null,
    sandboxPolicy: { mode: "full-access", approval: "never" },
    maxLifetimeMs: null,
    timezone: "UTC",
    notification: null,
    source: "ui",
    createdAt: 0,
    updatedAt: 0,
    lastRunAt: null,
    nextRunAt: null,
    lastRunStatus: null,
    ...overrides,
  };
}

const tasks: ScheduledTask[] = [
  makeTask({ id: "daily-report", name: "Daily report", prompt: "summarize the day", cron: "0 8 * * *" }),
  makeTask({ id: "nightly-backup", name: "Nightly backup", cron: "0 2 * * *", enabled: false }),
  makeTask({ id: "flaky-check", name: "Flaky check", cron: "*/5 * * * *", lastRunStatus: "error" }),
  makeTask({ id: "slow-check", name: "Slow check", cron: "0 * * * *", lastRunStatus: "timeout" }),
  makeTask({ id: "nightly-checks", name: "Nightly checks", cron: "0 3 * * *" }),
];

const ids = (list: ScheduledTask[]) => list.map((task) => task.id);

describe("isSchedulerErrorStatus", () => {
  it("counts failures, timeouts and interruptions as errors", () => {
    const errorish: TaskRunStatus[] = ["error", "timeout", "interrupted"];
    for (const status of errorish) expect(isSchedulerErrorStatus(status)).toBe(true);
  });

  it("does not flag success, running or a task that never ran", () => {
    expect(isSchedulerErrorStatus("success")).toBe(false);
    expect(isSchedulerErrorStatus("running")).toBe(false);
    expect(isSchedulerErrorStatus(null)).toBe(false);
  });
});

describe("filterSchedulerTasks", () => {
  it("keeps every task under the all filter", () => {
    expect(ids(filterSchedulerTasks(tasks, "all", ""))).toEqual(ids(tasks));
  });

  it("splits enabled from paused", () => {
    expect(ids(filterSchedulerTasks(tasks, "enabled", ""))).toEqual([
      "daily-report",
      "flaky-check",
      "slow-check",
      "nightly-checks",
    ]);
    expect(ids(filterSchedulerTasks(tasks, "disabled", ""))).toEqual(["nightly-backup"]);
  });

  it("keeps only tasks whose last run failed under the error filter", () => {
    expect(ids(filterSchedulerTasks(tasks, "error", ""))).toEqual(["flaky-check", "slow-check"]);
  });

  it("searches name, cron and prompt case-insensitively", () => {
    expect(ids(filterSchedulerTasks(tasks, "all", "NIGHTLY"))).toEqual(["nightly-backup", "nightly-checks"]);
    expect(ids(filterSchedulerTasks(tasks, "all", "summarize"))).toEqual(["daily-report"]);
    expect(ids(filterSchedulerTasks(tasks, "all", "*/5"))).toEqual(["flaky-check"]);
  });

  it("ignores surrounding whitespace in the query", () => {
    expect(ids(filterSchedulerTasks(tasks, "all", "   "))).toEqual(ids(tasks));
  });

  it("combines the filter and the query", () => {
    expect(ids(filterSchedulerTasks(tasks, "enabled", "nightly"))).toEqual(["nightly-checks"]);
  });

  it("returns nothing when the query matches nothing", () => {
    expect(filterSchedulerTasks(tasks, "all", "no-such-task")).toEqual([]);
  });
});

describe("countSchedulerTasks", () => {
  it("counts the tasks each filter pill would show", () => {
    expect(countSchedulerTasks(tasks, "all")).toBe(5);
    expect(countSchedulerTasks(tasks, "enabled")).toBe(4);
    expect(countSchedulerTasks(tasks, "disabled")).toBe(1);
    expect(countSchedulerTasks(tasks, "error")).toBe(2);
  });

  it("counts an empty list as zero", () => {
    expect(countSchedulerTasks([], "all")).toBe(0);
  });
});

describe("schedulerListState", () => {
  const phase = (input: {
    loaded: boolean;
    loadError: string | null;
    taskCount: number;
    visibleCount: number;
    query: string;
  }) => selectMainViewListPhase(schedulerListState(input));

  it("reads a failed load as an error instead of a never-ending skeleton", () => {
    expect(phase({ loaded: false, loadError: "boom", taskCount: 0, visibleCount: 0, query: "" })).toBe("error");
  });

  it("reads an unfinished load as loading", () => {
    expect(phase({ loaded: false, loadError: null, taskCount: 0, visibleCount: 0, query: "" })).toBe("loading");
  });

  it("tells an empty task list apart from a filter that matched nothing", () => {
    expect(phase({ loaded: true, loadError: null, taskCount: 0, visibleCount: 0, query: "" })).toBe("empty");
    expect(phase({ loaded: true, loadError: null, taskCount: 3, visibleCount: 0, query: "absent" })).toBe("no-match");
    expect(phase({ loaded: true, loadError: null, taskCount: 3, visibleCount: 0, query: "" })).toBe("no-match");
  });

  it("is ready once something is visible", () => {
    expect(phase({ loaded: true, loadError: null, taskCount: 3, visibleCount: 2, query: "nightly" })).toBe("ready");
  });
});

describe("schedulerVisibleIds", () => {
  it("keeps the order the list renders in", () => {
    expect(schedulerVisibleIds(tasks, "all", "")).toHaveLength(tasks.length);
    expect(schedulerVisibleIds(tasks, "error", "")).toEqual(["flaky-check", "slow-check"]);
  });
});

describe("schedulerSelectedAfterDelete", () => {
  const order = [makeTask({ id: "a" }), makeTask({ id: "b" }), makeTask({ id: "c" })];

  it("selects the neighbour of a deleted task instead of clearing the selection", () => {
    expect(schedulerSelectedAfterDelete(order, "b", "all", "", "b")).toBe("c");
    expect(schedulerSelectedAfterDelete(order, "c", "all", "", "c")).toBe("b");
  });

  it("keeps the selection when a task other than the selected one is deleted", () => {
    expect(schedulerSelectedAfterDelete(order, "a", "all", "", "c")).toBe("c");
  });

  it("clears the selection when the list runs out", () => {
    expect(schedulerSelectedAfterDelete([makeTask({ id: "a" })], "a", "all", "", "a")).toBeNull();
  });

  it("picks a neighbour from the filtered list the user is looking at", () => {
    const paused = [
      makeTask({ id: "a", enabled: false }),
      makeTask({ id: "b" }),
      makeTask({ id: "c", enabled: false }),
    ];
    expect(schedulerSelectedAfterDelete(paused, "a", "disabled", "", "a")).toBe("c");
  });
});
