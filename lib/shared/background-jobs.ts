import { waitCommandStatusText, type BackgroundCommandStatus, type TranslateStatus } from "./wait-command-tool-types";

export const BACKGROUND_JOB_OUTPUT_TAIL_BYTES = 16 * 1024;
export const BACKGROUND_JOB_VIEW_LIMIT = 20;

export interface BackgroundJobView {
  jobId: string;
  command: string;
  cwd: string;
  status: BackgroundCommandStatus;
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
  output: string;
  outputTruncated: boolean;
}

export function runningBackgroundJobCount(jobs: readonly { status: BackgroundCommandStatus }[]): number {
  return jobs.filter((job) => job.status === "running").length;
}

export function hasRunningBackgroundJob(jobs: readonly { status: BackgroundCommandStatus }[]): boolean {
  return runningBackgroundJobCount(jobs) > 0;
}

export function resolveBackgroundJobDuration(
  job: Pick<BackgroundJobView, "startedAt" | "endedAt">,
  now: number,
): number {
  return Math.max(0, (job.endedAt ?? now) - job.startedAt);
}

export function backgroundJobStateColor(status: BackgroundCommandStatus | null, exitCode: number | null): string {
  if (status === "running") return "var(--warning)";
  if (status === "exited") return exitCode === 0 ? "var(--success)" : "var(--error)";
  if (status === "cancelled") return "var(--error)";
  return "var(--text-dim)";
}

export function backgroundJobStatusLabel(
  status: BackgroundCommandStatus | null,
  exitCode: number | null,
  translate: TranslateStatus,
): string {
  return status === null ? "" : waitCommandStatusText(status, exitCode, translate);
}
