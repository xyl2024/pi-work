import type { ScheduledTask, TaskRunStatus } from "./scheduler";
import { filterMainViewRows } from "./main-view-filter";
import { mainViewListSettled, type MainViewListStateInput } from "./main-view-list-state";
import { reconcileMainViewSelection } from "./main-view-selection";

export type SchedulerFilter = "all" | "enabled" | "disabled" | "error";

export function isSchedulerErrorStatus(status: TaskRunStatus | null): boolean {
  return status === "error" || status === "timeout" || status === "interrupted";
}

function matchesSchedulerFilter(task: ScheduledTask, filter: SchedulerFilter): boolean {
  if (filter === "enabled" && !task.enabled) return false;
  if (filter === "disabled" && task.enabled) return false;
  if (filter === "error" && !isSchedulerErrorStatus(task.lastRunStatus)) return false;
  return true;
}

export function filterSchedulerTasks(
  tasks: readonly ScheduledTask[],
  filter: SchedulerFilter,
  query: string,
): ScheduledTask[] {
  return filterMainViewRows(
    tasks.filter((task) => matchesSchedulerFilter(task, filter)),
    query,
    (task) => [task.name, task.cron, task.prompt],
  );
}

export function countSchedulerTasks(tasks: ScheduledTask[], filter: SchedulerFilter): number {
  switch (filter) {
    case "all":
      return tasks.length;
    case "enabled":
      return tasks.filter((task) => task.enabled).length;
    case "disabled":
      return tasks.filter((task) => !task.enabled).length;
    case "error":
      return tasks.filter((task) => isSchedulerErrorStatus(task.lastRunStatus)).length;
  }
}

export function schedulerVisibleIds(
  tasks: readonly ScheduledTask[],
  filter: SchedulerFilter,
  query: string,
): string[] {
  return filterSchedulerTasks(tasks, filter, query).map((task) => task.id);
}

export function schedulerSelectedAfterDelete(
  tasks: readonly ScheduledTask[],
  deletedTaskId: string,
  filter: SchedulerFilter,
  query: string,
  selectedTaskId: string | null,
): string | null {
  const remaining = tasks.filter((task) => task.id !== deletedTaskId);
  const selection = reconcileMainViewSelection(
    schedulerVisibleIds(remaining, filter, query),
    selectedTaskId,
    schedulerVisibleIds(tasks, filter, query),
  );
  return selection.action === "clear" ? null : selection.id;
}

export function schedulerListState(input: {
  loaded: boolean;
  loadError: string | null;
  taskCount: number;
  visibleCount: number;
  query: string;
}): MainViewListStateInput {
  return {
    loaded: mainViewListSettled(input.loaded, input.loadError),
    error: input.loadError,
    totalCount: input.taskCount,
    visibleCount: input.visibleCount,
    query: input.query,
  };
}
