import {
  getBackgroundShellJobs,
  type BackgroundShellJob,
  type BackgroundShellJobs,
} from "@/lib/server/background-shell-jobs";
import { BACKGROUND_JOB_OUTPUT_TAIL_BYTES, type BackgroundJobView } from "@/lib/shared/background-jobs";
import type { AgentHostBackgroundJobDetail } from "@/lib/shared/agent-host-protocol";
import { resolveAgentRuntimeMode, type AgentRuntimeMode } from "./agent-host/mode";
import { tryReadHostSessionDetail } from "./agent-host/query";

export interface ReadBackgroundJobViewsOptions {
  jobs?: BackgroundShellJobs;
  maxOutputBytes?: number;
}

export interface ReadBackgroundJobViewsForSessionOptions extends ReadBackgroundJobViewsOptions {
  query?: (sessionId: string) => Promise<AgentHostBackgroundJobDetail[] | null>;
  mode?: AgentRuntimeMode;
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

export async function readBackgroundJobViewsForSession(
  sessionId: string,
  options: ReadBackgroundJobViewsForSessionOptions = {},
): Promise<BackgroundJobView[]> {
  if (options.jobs) return readBackgroundJobViews(sessionId, options);
  const mode = options.mode ?? resolveAgentRuntimeMode();
  if (mode === "in-process") return readBackgroundJobViews(sessionId, options);
  const query = options.query ?? ((id: string) => tryReadHostSessionDetail(id, "background_jobs"));
  const detail = await query(sessionId);
  if (detail) return detail;
  return readBackgroundJobViews(sessionId, options);
}
