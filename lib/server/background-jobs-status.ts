import type { BackgroundJobView } from "@/lib/shared/background-jobs";
import type { AgentHostBackgroundJobsSnapshot } from "@/lib/shared/agent-host-protocol";
import { cwdTopic } from "@/lib/shared/status-stream";
import { backgroundJobViews, type BackgroundJobViewSource } from "./background-job-view";
import { notifyStatus } from "./status-stream/events";

export type CwdBackgroundJobs = Record<string, BackgroundJobView[]>;

const snapshots = new Map<string, AgentHostBackgroundJobsSnapshot>();

export function backgroundJobsSnapshot(
  sessionId: string,
  cwd: string,
  jobs: readonly BackgroundJobViewSource[],
): AgentHostBackgroundJobsSnapshot {
  return { sessionId, cwd, jobs: backgroundJobViews(jobs) };
}

export function applyBackgroundJobsSnapshot(snapshot: AgentHostBackgroundJobsSnapshot): void {
  if (snapshot.jobs.length === 0) snapshots.delete(snapshot.sessionId);
  else snapshots.set(snapshot.sessionId, snapshot);
  notifyStatus(cwdTopic(snapshot.cwd));
}

export function backgroundJobsOfCwd(cwd: string): CwdBackgroundJobs {
  const jobs: CwdBackgroundJobs = {};
  for (const snapshot of snapshots.values()) {
    if (snapshot.cwd !== cwd || snapshot.jobs.length === 0) continue;
    jobs[snapshot.sessionId] = snapshot.jobs;
  }
  return jobs;
}

export function clearBackgroundJobs(): void {
  for (const cwd of new Set([...snapshots.values()].map((snapshot) => snapshot.cwd))) {
    notifyStatus(cwdTopic(cwd));
  }
  snapshots.clear();
}
