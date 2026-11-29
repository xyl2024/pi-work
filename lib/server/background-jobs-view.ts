import {
  getBackgroundShellJobs,
  type BackgroundShellJob,
  type BackgroundShellJobs,
} from "@/lib/server/background-shell-jobs";
import { BACKGROUND_JOB_OUTPUT_TAIL_BYTES, type BackgroundJobView } from "@/lib/shared/background-jobs";

export interface ReadBackgroundJobViewsOptions {
  jobs?: BackgroundShellJobs;
  maxOutputBytes?: number;
}

function toView(job: BackgroundShellJob, maxOutputBytes: number): BackgroundJobView {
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

export function readBackgroundJobViews(
  sessionId: string,
  options: ReadBackgroundJobViewsOptions = {},
): BackgroundJobView[] {
  const jobs = options.jobs ?? getBackgroundShellJobs();
  const maxOutputBytes = options.maxOutputBytes ?? BACKGROUND_JOB_OUTPUT_TAIL_BYTES;
  return jobs.list(sessionId).reverse().map((job) => toView(job, maxOutputBytes));
}
