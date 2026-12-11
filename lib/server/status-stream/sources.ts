import type { CwdStatus, GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import { cwdOfTopic } from "@/lib/shared/status-stream";
import { runningSessionsPayload } from "@/lib/shared/running-sessions";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { readGitSummary } from "@/lib/server/status-bar";
import { backgroundJobsOfCwd } from "@/lib/server/background-jobs-status";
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

function cwdSource(topic: `cwd:${string}`): StatusSource<CwdStatus> {
  const cwd = cwdOfTopic(topic);
  let fresh = true;
  return {
    snapshot: async () => {
      const force = fresh;
      fresh = false;
      return { git: await readGitSummary(cwd, { force }), jobs: backgroundJobsOfCwd(cwd) };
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
    switch (topic) {
      case "global":
        return globalSource();
      case "session":
        return sessionSource();
      default:
        return cwdSource(topic);
    }
  };
}
