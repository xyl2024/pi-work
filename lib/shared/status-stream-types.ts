import type { GitWorkingSummary } from "./git-summary";
import type { RunningSessionsPayload } from "./running-sessions";
import type { SchedulerFinishedRun } from "./scheduler-unread";

export interface SchedulerStatus {
  running: number;
  finished: SchedulerFinishedRun[];
}

export interface GlobalStatus {
  scheduler: SchedulerStatus;
}

export type SessionStatus = RunningSessionsPayload;

export interface CwdStatus {
  git: GitWorkingSummary;
}
