import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import {
  getBackgroundShellJobs,
  MAX_INCREMENT_BYTES,
  type BackgroundShellJob,
  type BackgroundShellJobs,
} from "@/lib/server/background-shell-jobs";
import { applySandboxReport, sandboxField } from "@/lib/server/sandbox/outcome";
import {
  WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS,
  WAIT_COMMAND_MAX_TIMEOUT_SECONDS,
  WAIT_COMMAND_TOOL_NAME,
  waitCommandStatusText,
  type WaitCommandDetails,
} from "@/lib/shared/wait-command-tool-types";

const WaitCommandParams = Type.Object(
  {
    job_id: Type.Optional(
      Type.String({
        description:
          "Background job id reported by a handed-off bash or powershell call, such as 'job-3'. Omit it to list this session's background jobs with their ids, status and elapsed time.",
      }),
    ),
    timeout: Type.Optional(
      Type.Number({
        minimum: 0,
        description: `Maximum seconds to wait for the job to exit before returning (default ${WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS}, capped at ${WAIT_COMMAND_MAX_TIMEOUT_SECONDS}). It is the synchronous wait budget, not the job's lifetime: when it elapses the job keeps running and you can call this again. Fractional seconds are allowed.`,
      }),
    ),
    cancel: Type.Optional(
      Type.Boolean({
        description: "Stop the job instead of only reading it: sends SIGTERM, then SIGKILL after 5 seconds.",
      }),
    ),
  },
  { additionalProperties: false },
);

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }], details: undefined };
}

function jobResult(job: BackgroundShellJob, text: string) {
  const result = {
    content: [{ type: "text" as const, text }],
    details: detailsOf(job),
  };
  return applySandboxReport(result, job.sandboxReport());
}

function describeStatus(job: BackgroundShellJob): string {
  if (job.status === "cancelled" && !job.hasEnded) {
    return `${waitCommandStatusText(job.status, job.exitCode)}; its process has not exited yet`;
  }
  return waitCommandStatusText(job.status, job.exitCode);
}

function detailsOf(job: BackgroundShellJob): WaitCommandDetails {
  return {
    jobId: job.id,
    status: job.status,
    exitCode: job.exitCode,
    elapsedMs: Math.max(0, Date.now() - job.startedAt),
  };
}

function clampTimeoutMs(timeout: number | undefined): number {
  if (typeof timeout !== "number" || !Number.isFinite(timeout)) {
    return WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS * 1000;
  }
  const seconds = Math.min(Math.max(timeout, 0), WAIT_COMMAND_MAX_TIMEOUT_SECONDS);
  return Math.round(seconds * 1000);
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
}

function summarizeCommand(command: string): string {
  const oneLine = command.replace(/\s+/g, " ").trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 79)}…` : oneLine;
}

function describeJobLine(job: BackgroundShellJob, now: number): string {
  const status = job.status === "exited" ? `exited (code ${job.exitCode})` : job.status;
  const mode = job.sandboxReport()?.mode;
  const sandbox = mode ? `  ${mode}` : "";
  return `- ${job.id}  ${status}  ${formatElapsed(now - job.startedAt)}${sandbox}  ${summarizeCommand(job.command)}`;
}

function describeJobList(jobs: BackgroundShellJob[]) {
  const structuredContent = {
    jobs: jobs.map((job) => {
      const report = job.sandboxReport();
      return { jobId: job.id, ...(report ? { sandbox: sandboxField(report) } : {}) };
    }),
  };
  if (jobs.length === 0) return { ...textResult("No background jobs in this session."), structuredContent };
  const now = Date.now();
  const lines = jobs.map((job) => describeJobLine(job, now));
  return {
    ...textResult([`Background jobs in this session (${jobs.length}):`, ...lines].join("\n")),
    structuredContent,
  };
}

function waitForExit(job: BackgroundShellJob, waitMs: number, signal: AbortSignal | undefined): Promise<void> {
  if (job.status !== "running" || waitMs <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let release: Array<() => void> = [];
    const finish = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      for (const off of release) off();
      release = [];
      resolve();
    };
    const onAbort = (): void => finish();
    release = [job.onExit(finish)];
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
      release.push(() => signal.removeEventListener("abort", onAbort));
    }
    timer = setTimeout(finish, waitMs);
    timer.unref();
  });
}

async function readIncrement(
  job: BackgroundShellJob,
  waitMs: number,
  signal: AbortSignal | undefined,
): Promise<{ text: string; truncated: boolean }> {
  await waitForExit(job, waitMs, signal);
  return job.takeUnreadIncrement();
}

function describeIncrement(job: BackgroundShellJob, unread: { text: string; truncated: boolean }): string {
  const body = unread.text || "(no new output)";
  if (!unread.truncated) return body;
  return `${body}\n\n(The new output was truncated to the first ${MAX_INCREMENT_BYTES / 1024}KB. Full output: ${job.outputFile})`;
}

export interface WaitCommandToolOptions {
  jobs?: BackgroundShellJobs;
}

export function createWaitCommandTool(toolOptions: WaitCommandToolOptions = {}) {
  const jobsOf = (): BackgroundShellJobs => toolOptions.jobs ?? getBackgroundShellJobs();

  return defineTool<typeof WaitCommandParams, WaitCommandDetails | undefined>({
    name: WAIT_COMMAND_TOOL_NAME,
    label: "Wait for background job",
    description:
      "Wait for a background job that a handed-off bash or powershell call left running, then read what it produced. Waits until the job exits or until timeout seconds elapse (default 600); when it returns before the job ended, the job keeps running and you can call it again. Returns the output produced since the last read plus the exit code once it finished, at most 32KB per read, naming the full output file when it truncates. Omit job_id to list this session's background jobs. Pass cancel: true to stop the job and its process tree instead, which returns its final output and exit code.",
    parameters: WaitCommandParams,
    promptSnippet:
      "Wait for a background command to finish, read its new output and exit code, list this session's background jobs, or cancel one.",
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const sessionId = ctx?.sessionManager.getSessionId();
      if (!sessionId) return textResult("wait_command needs an active session to find background jobs.");

      const jobs = jobsOf();
      const jobId = params.job_id?.trim();
      if (!jobId) return describeJobList(jobs.list(sessionId));

      const job = jobs.get(sessionId, jobId);
      if (!job) return textResult(`No background job ${jobId} in this session.`);

      if (params.cancel) {
        await jobs.cancel(job);
        return jobResult(
          job,
          `Background job ${job.id}: ${describeStatus(job)}.\n\n${describeIncrement(job, job.takeUnreadIncrement())}`,
        );
      }

      const output = await readIncrement(job, clampTimeoutMs(params.timeout), signal);
      return jobResult(
        job,
        `Background job ${job.id}: ${describeStatus(job)}.\n\n${describeIncrement(job, output)}`,
      );
    },
  });
}

export const waitCommandTool = createWaitCommandTool();
