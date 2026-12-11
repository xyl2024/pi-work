import type { CwdStatus, GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import { cwdOfTopic } from "@/lib/shared/status-stream";
import { runningSessionsPayload } from "@/lib/shared/running-sessions";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { readGitSummary } from "@/lib/server/status-bar";
import { summarize } from "@/lib/server/token-audit-store";
import type { StatusSource, StatusSourceFactory } from "./broadcaster";
import { onStatusChange } from "./events";
import { createFallbackPoll } from "./fallback-poll";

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

export interface CwdSourceOptions {
  fallbackPollMs?: number;
  fallbackMinGapMs?: number;
}

export function createCwdSource(
  topic: `cwd:${string}`,
  options: CwdSourceOptions = {},
): StatusSource<CwdStatus> {
  const cwd = cwdOfTopic(topic);
  let forced = true;
  let listener: (() => void) | null = null;
  const poll = createFallbackPoll({
    intervalMs: options.fallbackPollMs,
    minGapMs: options.fallbackMinGapMs,
    onChange: () => listener?.(),
  });
  const silence = () => {
    poll.stop();
    listener = null;
  };
  return {
    snapshot: async () => {
      const force = forced;
      forced = false;
      const git = await readGitSummary(cwd, { force });
      poll.noteFetch();
      return { git };
    },
    subscribe: (onChange) => {
      listener = onChange;
      const stopSignal = onStatusChange(topic, () => {
        forced = true;
        onChange();
      });
      poll.start();
      return () => {
        stopSignal();
        silence();
      };
    },
    dispose: silence,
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
        return createCwdSource(topic);
    }
  };
}
