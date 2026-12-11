import type { GitWorkingSummary } from "./git-summary";
import type { RunningSessionsPayload } from "./running-sessions";
import type { SchedulerFinishedRun } from "./scheduler-unread";
import type { BackgroundJobView } from "./background-jobs";

export interface SchedulerStatus {
  running: number;
  finished: SchedulerFinishedRun[];
}

export interface GlobalStatus {
  scheduler: SchedulerStatus;
  today: GlobalTodayUsage;
}

export interface GlobalTodayUsage {
  tokens: number;
  cost: number;
}

export type SessionStatus = RunningSessionsPayload;

export interface CwdStatus {
  git: GitWorkingSummary;
  jobs: Record<string, BackgroundJobView[]>;
}
