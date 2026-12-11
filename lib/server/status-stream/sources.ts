import { cwdOfTopic } from "@/lib/shared/status-stream";
import type { CwdStatus, GlobalStatus } from "@/lib/shared/status-stream-types";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { readGitSummary } from "@/lib/server/status-bar";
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

function cwdSource(topic: `cwd:${string}`): StatusSource<CwdStatus> {
  const cwd = cwdOfTopic(topic);
  let fresh = true;
  return {
    snapshot: async () => {
      const force = fresh;
      fresh = false;
      return { git: await readGitSummary(cwd, { force }) };
    },
    subscribe: (onChange) =>
      onStatusChange(topic, () => {
        fresh = true;
        onChange();
      }),
    dispose: () => {},
  };
}

export function createStatusSources(): StatusSourceFactory {
  return (topic) => {
    if (topic === "global") return globalSource();
    if (topic === "session") throw new Error(`status topic not implemented: ${topic}`);
    return cwdSource(topic);
  };
}
