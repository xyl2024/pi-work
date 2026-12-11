import {
  BACKGROUND_JOB_OUTPUT_TAIL_BYTES,
  BACKGROUND_JOB_VIEW_LIMIT,
  type BackgroundJobView,
} from "@/lib/shared/background-jobs";
import type { BackgroundCommandStatus } from "@/lib/shared/wait-command-tool-types";

export interface BackgroundJobViewSource {
  readonly id: string;
  readonly command: string;
  readonly cwd: string;
  readonly status: BackgroundCommandStatus;
  readonly exitCode: number | null;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readOutputTail(maxBytes: number): { text: string; truncated: boolean };
}

export interface BackgroundJobViewsOptions {
  maxOutputBytes?: number;
  limit?: number;
}

export function backgroundJobView(
  job: BackgroundJobViewSource,
  maxOutputBytes = BACKGROUND_JOB_OUTPUT_TAIL_BYTES,
): BackgroundJobView {
  const output = job.readOutputTail(maxOutputBytes);
  return {
    jobId: job.id,
    command: job.command,
    cwd: job.cwd,
    status: job.status,
    exitCode: job.exitCode,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    output: output.text,
    outputTruncated: output.truncated,
  };
}

export function backgroundJobViews(
  jobs: readonly BackgroundJobViewSource[],
  options: BackgroundJobViewsOptions = {},
): BackgroundJobView[] {
  const limit = options.limit ?? BACKGROUND_JOB_VIEW_LIMIT;
  return [...jobs]
    .reverse()
    .slice(0, limit)
    .map((job) => backgroundJobView(job, options.maxOutputBytes ?? BACKGROUND_JOB_OUTPUT_TAIL_BYTES));
}
