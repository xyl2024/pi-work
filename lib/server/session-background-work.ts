import type { SessionRuntimeBackgroundWork } from "../shared/session-runtime";
import { getBackgroundShellJobs } from "./background-shell-jobs";
import { getExistingSubagentTaskManager } from "./subagent-tasks";

export function countRunningBackgroundJobs(sessionId?: string): number {
  return getBackgroundShellJobs().runningCount(sessionId);
}

export function countUnfinishedSubagentTasks(parentSessionId?: string): number {
  return getExistingSubagentTaskManager()?.unfinishedCount(parentSessionId) ?? 0;
}

export function countSessionBackgroundWork(sessionId: string): SessionRuntimeBackgroundWork {
  return {
    runningJobs: countRunningBackgroundJobs(sessionId),
    unfinishedSubagentTasks: countUnfinishedSubagentTasks(sessionId),
  };
}
