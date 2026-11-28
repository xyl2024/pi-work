import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import {
  getBackgroundShellJobs,
  MAX_INCREMENT_BYTES,
  type BackgroundShellJob,
  type BackgroundShellJobs,
} from "@/lib/server/background-shell-jobs";
import {
  WAIT_COMMAND_DEFAULT_WAIT_MS,
  WAIT_COMMAND_MAX_WAIT_MS,
  WAIT_COMMAND_TOOL_NAME,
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
    wait_ms: Type.Optional(
      Type.Number({
        minimum: 0,
        description: `How long to wait for new output before returning, in milliseconds. Defaults to ${WAIT_COMMAND_DEFAULT_WAIT_MS}, capped at ${WAIT_COMMAND_MAX_WAIT_MS}.`,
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

function describeStatus(job: BackgroundShellJob): string {
  if (!job.hasEnded) return "is still running";
  if (job.status === "cancelled") {
    return job.exitCode === null ? "was cancelled" : `was cancelled (exit code ${job.exitCode})`;
  }
  return `exited with code ${job.exitCode}`;
}

function clampWaitMs(waitMs: number | undefined): number {
  if (typeof waitMs !== "number" || !Number.isFinite(waitMs)) return WAIT_COMMAND_DEFAULT_WAIT_MS;
  return Math.min(Math.max(waitMs, 0), WAIT_COMMAND_MAX_WAIT_MS);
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
  return `- ${job.id}  ${status}  ${formatElapsed(now - job.startedAt)}  ${summarizeCommand(job.command)}`;
}

function describeJobList(jobs: BackgroundShellJob[]): string {
  if (jobs.length === 0) return "No background jobs in this session.";
  const now = Date.now();
  const lines = jobs.map((job) => describeJobLine(job, now));
  return [`Background jobs in this session (${jobs.length}):`, ...lines].join("\n");
}

function waitForActivity(job: BackgroundShellJob, waitMs: number): Promise<void> {
  if (job.status !== "running") return Promise.resolve();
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
    release = [job.onOutput(finish), job.onExit(finish)];
    timer = setTimeout(finish, waitMs);
    timer.unref();
  });
}

async function readIncrement(job: BackgroundShellJob, waitMs: number): Promise<{ text: string; truncated: boolean }> {
  const unread = job.takeUnreadIncrement();
  if (unread.text || job.status !== "running") return unread;
  await waitForActivity(job, waitMs);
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
    label: "Wait for command",
    description:
      "Read a background job that a handed-off bash or powershell call left running. Pass its job id to get the output produced since the last read, plus the exit code once it finished; omit job_id to list this session's background jobs. Waits for new output or for the job to exit, up to wait_ms; when it returns before the job ended, the job keeps running and you can call it again. One read returns at most 32KB and names the full output file when it truncates. Pass cancel: true to stop the job and its process tree instead, which returns its final output and exit code.",
    parameters: WaitCommandParams,
    promptSnippet:
      "Read a background command's new output and exit code, list this session's background jobs, or cancel one.",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const sessionId = ctx?.sessionManager.getSessionId();
      if (!sessionId) return textResult("wait_command needs an active session to find background jobs.");

      const jobs = jobsOf();
      const jobId = params.job_id?.trim();
      if (!jobId) return textResult(describeJobList(jobs.list(sessionId)));

      const job = jobs.get(sessionId, jobId);
      if (!job) return textResult(`No background job ${jobId} in this session.`);

      if (params.cancel) {
        await jobs.cancel(job);
        const statusText = job.hasEnded ? describeStatus(job) : "was cancelled, but its process has not exited yet";
        return {
          content: [
            {
              type: "text" as const,
              text: `Background job ${job.id} ${statusText}.\n\n${describeIncrement(job, job.takeUnreadIncrement())}`,
            },
          ],
          details: { jobId: job.id, status: job.status, exitCode: job.exitCode },
        };
      }

      const output = await readIncrement(job, clampWaitMs(params.wait_ms));
      const details: WaitCommandDetails = { jobId: job.id, status: job.status, exitCode: job.exitCode };
      return {
        content: [
          { type: "text" as const, text: `Background job ${job.id} ${describeStatus(job)}.\n\n${describeIncrement(job, output)}` },
        ],
        details,
      };
    },
  });
}

export const waitCommandTool = createWaitCommandTool();
