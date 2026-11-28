import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import {
  getBackgroundShellJobs,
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
        description: "Background job id reported by a handed-off bash or powershell call, such as 'job-3'.",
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

async function readWithWait(job: BackgroundShellJob, waitMs: number): Promise<string> {
  const unread = job.takeUnreadOutput();
  if (unread || job.status !== "running") return unread;
  await Promise.race([job.outputArrived(), job.exited(), delay(waitMs)]);
  return job.takeUnreadOutput();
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
      "Read a background job that a handed-off bash or powershell call left running. Pass its job id to get the new output since the last read, plus the exit code once it finished. Waits for new output or for the job to exit, up to wait_ms; when it returns before the job ended, the job keeps running and you can call it again. Pass cancel: true to stop the job and its process tree instead, which returns its final output and exit code.",
    parameters: WaitCommandParams,
    promptSnippet: "Read or cancel a background command: new output, exit code, and whether it is still running.",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const sessionId = ctx?.sessionManager.getSessionId();
      if (!sessionId) return textResult("wait_command needs an active session to find background jobs.");

      const jobId = params.job_id?.trim();
      if (!jobId) return textResult("Pass job_id: the id a handed-off bash or powershell call reported.");

      const jobs = jobsOf();
      const job = jobs.get(sessionId, jobId);
      if (!job) return textResult(`No background job ${jobId} in this session.`);

      if (params.cancel) {
        await jobs.cancel(job);
        const output = job.takeUnreadOutput();
        const statusText = job.hasEnded ? describeStatus(job) : "was cancelled, but its process has not exited yet";
        return {
          content: [{ type: "text" as const, text: `Background job ${job.id} ${statusText}.\n\n${output || "(no new output)"}` }],
          details: { jobId: job.id, status: job.status, exitCode: job.exitCode },
        };
      }

      const output = await readWithWait(job, clampWaitMs(params.wait_ms));
      const details: WaitCommandDetails = { jobId: job.id, status: job.status, exitCode: job.exitCode };
      return {
        content: [{ type: "text" as const, text: `Background job ${job.id} ${describeStatus(job)}.\n\n${output || "(no new output)"}` }],
        details,
      };
    },
  });
}

export const waitCommandTool = createWaitCommandTool();
