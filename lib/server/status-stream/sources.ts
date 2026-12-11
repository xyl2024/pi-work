import type { GlobalStatus } from "@/lib/shared/status-stream-types";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { summarize } from "@/lib/server/token-audit-store";
import type { StatusSource, StatusSourceFactory } from "./broadcaster";
import { onStatusChange } from "./events";

export const SCHEDULER_FINISHED_RUNS_LIMIT = 100;

function readTodayUsage(): GlobalStatus["today"] {
  const totals = summarize("today", "none").totals;
  return {
    tokens: totals.inputTokens + totals.outputTokens + totals.cacheReadTokens + totals.cacheWriteTokens,
    cost: totals.costTotal,
  };
}

function readGlobalStatus(): GlobalStatus {
  return {
    scheduler: {
      running: countRunningRuns(),
      finished: listRecentFinishedRuns(SCHEDULER_FINISHED_RUNS_LIMIT),
    },
    today: readTodayUsage(),
  };
}

function globalSource(): StatusSource<GlobalStatus> {
  return {
    snapshot: readGlobalStatus,
    subscribe: (onChange) => onStatusChange("global", onChange),
    dispose: () => {},
  };
}

export function createStatusSources(): StatusSourceFactory {
  return (topic) => {
    switch (topic) {
      case "global":
        return globalSource();
      default:
        throw new Error(`status topic not implemented: ${topic}`);
    }
  };
}
