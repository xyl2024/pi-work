import { getBackgroundShellJobs, type BackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import type { BackgroundJobView } from "@/lib/shared/background-jobs";
import type { AgentHostBackgroundJobDetail } from "@/lib/shared/agent-host-protocol";
import type { AgentRuntimeMode } from "./agent-host/mode";
import { readHostDetailOrLocal } from "./agent-host/query";
import { backgroundJobViews } from "./background-job-view";

export interface ReadBackgroundJobViewsOptions {
  jobs?: BackgroundShellJobs;
  maxOutputBytes?: number;
  limit?: number;
}

export interface ReadBackgroundJobViewsForSessionOptions extends ReadBackgroundJobViewsOptions {
  query?: (sessionId: string) => Promise<AgentHostBackgroundJobDetail[] | null>;
  mode?: AgentRuntimeMode;
}

export function readBackgroundJobViews(
  sessionId: string,
  options: ReadBackgroundJobViewsOptions = {},
): BackgroundJobView[] {
  const jobs = options.jobs ?? getBackgroundShellJobs();
  return backgroundJobViews(jobs.list(sessionId), options);
}

export async function readBackgroundJobViewsForSession(
  sessionId: string,
  options: ReadBackgroundJobViewsForSessionOptions = {},
): Promise<BackgroundJobView[]> {
  const local = () => readBackgroundJobViews(sessionId, options);
  if (options.jobs) return local();
  return await readHostDetailOrLocal(sessionId, "background_jobs", options, local, (detail) => detail);
}
