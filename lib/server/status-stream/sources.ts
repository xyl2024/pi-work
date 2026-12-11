import type { GlobalStatus } from "@/lib/shared/status-stream-types";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import type { StatusSource, StatusSourceFactory } from "./broadcaster";
import { onStatusChange } from "./events";

export const SCHEDULER_FINISHED_RUNS_LIMIT = 100;

function readGlobalStatus(): GlobalStatus {
  return {
    scheduler: {
      running: countRunningRuns(),
      finished: listRecentFinishedRuns(SCHEDULER_FINISHED_RUNS_LIMIT),
    },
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
