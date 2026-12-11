import type { ChannelLiveState, CwdStatus, GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import { cwdOfTopic } from "@/lib/shared/status-stream";
import { runningSessionsPayload } from "@/lib/shared/running-sessions";
import { countRunningRuns, listRecentFinishedRuns } from "@/lib/server/scheduler/store";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { readGitSummary } from "@/lib/server/status-bar";
import { backgroundJobsOfCwd } from "@/lib/server/background-jobs-status";
import { summarize } from "@/lib/server/token-audit-store";
import { listActivity } from "@/lib/server/channels/activity";
import { listChannels } from "@/lib/server/channels/db";
import { listWorkerHealth } from "@/lib/server/channels/health";
import { isRunning } from "@/lib/server/channels/manager";
import { channelWorkspaceAvailable } from "@/lib/server/channels/workspace";
import type { StatusSource, StatusSourceFactory } from "./broadcaster";
import { createSignalCoalescer, GLOBAL_SIGNAL_WINDOW_MS } from "./coalesce";
import { onStatusChange } from "./events";
import { createFallbackPoll } from "./fallback-poll";

export const SCHEDULER_FINISHED_RUNS_LIMIT = 100;
export const CHANNEL_ACTIVITY_LIMIT = 50;
export const CHANNEL_ACTIVITY_FRAME_BUDGET = 200;
export const GLOBAL_FALLBACK_MS = 30_000;

function readTodayUsage(): GlobalStatus["today"] {
  const totals = summarize("today", "none").totals;
  return {
    tokens: totals.inputTokens + totals.outputTokens + totals.cacheReadTokens + totals.cacheWriteTokens,
    cost: totals.costTotal,
  };
}

function activityBudget(channelCount: number): number {
  return Math.min(
    CHANNEL_ACTIVITY_LIMIT,
    Math.max(1, Math.floor(CHANNEL_ACTIVITY_FRAME_BUDGET / Math.max(1, channelCount))),
  );
}

async function readChannelsStatus(): Promise<GlobalStatus["channels"]> {
  const channels = listChannels();
  const health = listWorkerHealth();
  const perChannel = activityBudget(channels.length);
  const live: ChannelLiveState[] = [];
  for (const channel of channels) {
    live.push({
      id: channel.id,
      monitorRunning: isRunning(channel.id),
      workspaceAvailable: await channelWorkspaceAvailable(channel.workspaceId),
      health: health.get(channel.id) ?? null,
      activity: listActivity(channel.id, perChannel),
    });
  }
  return {
    connected: channels.filter((channel) => channel.status === "connected").length,
    live,
  };
}

async function readGlobalStatus(): Promise<GlobalStatus> {
  return {
    scheduler: {
      running: countRunningRuns(),
      finished: listRecentFinishedRuns(SCHEDULER_FINISHED_RUNS_LIMIT),
    },
    today: readTodayUsage(),
    channels: await readChannelsStatus(),
  };
}

function globalSource(options: StatusSourceOptions = {}): StatusSource<GlobalStatus> {
  let listener: (() => void) | null = null;
  const poll = createFallbackPoll({
    intervalMs: options.fallbackPollMs ?? GLOBAL_FALLBACK_MS,
    minGapMs: options.fallbackMinGapMs,
    onChange: () => listener?.(),
  });
  const coalescer = createSignalCoalescer(
    () => listener?.(),
    options.globalSignalWindowMs ?? GLOBAL_SIGNAL_WINDOW_MS,
  );
  const silence = () => {
    poll.stop();
    coalescer.dispose();
    listener = null;
  };
  return {
    snapshot: readGlobalStatus,
    subscribe: (onChange) => {
      listener = onChange;
      const stopSignal = onStatusChange("global", () => coalescer.signal());
      poll.start();
      return () => {
        stopSignal();
        silence();
      };
    },
    dispose: silence,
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

export interface StatusSourceOptions {
  fallbackPollMs?: number;
  fallbackMinGapMs?: number;
  globalSignalWindowMs?: number;
}

export function createCwdSource(
  topic: `cwd:${string}`,
  options: StatusSourceOptions = {},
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
      return { git, jobs: backgroundJobsOfCwd(cwd) };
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

export function createStatusSources(options: StatusSourceOptions = {}): StatusSourceFactory {
  return (topic) => {
    switch (topic) {
      case "global":
        return globalSource(options);
      case "session":
        return sessionSource();
      default:
        return createCwdSource(topic, options);
    }
  };
}
