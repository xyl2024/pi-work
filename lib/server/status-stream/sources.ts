import type { GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import { runningSessionsPayload } from "@/lib/shared/running-sessions";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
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

async function readSessionStatus(): Promise<SessionStatus> {
  const sessions = await listAllSessionsHeaderOnly();
  return runningSessionsPayload(listRunningRpcSessions(), sessions);
}

function sessionSource(): StatusSource<SessionStatus> {
  return {
    snapshot: readSessionStatus,
    subscribe: (onChange) => onStatusChange("session", onChange),
    dispose: () => {},
  };
}

export function createStatusSources(): StatusSourceFactory {
  return (topic) => {
    switch (topic) {
      case "global":
        return globalSource();
      case "session":
        return sessionSource();
      default:
        throw new Error(`status topic not implemented: ${topic}`);
    }
  };
}
