import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { constants as osConstants, tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { createWaitCommandTool, waitCommandTool } from "@/lib/server/wait-command-tool";
import {
  WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS,
  WAIT_COMMAND_MAX_TIMEOUT_SECONDS,
} from "@/lib/shared/wait-command-tool-types";
import {
  BackgroundShellJobs,
  JOB_RETENTION_MS,
  MAX_CONCURRENT_JOBS,
  createBackgroundShellBashOperations,
  getBackgroundShellJobs,
  setCommandSyncWaitSecondsForTests,
  type BackgroundShellJob,
} from "@/lib/server/background-shell-jobs";

const MAX_INCREMENT_BYTES = 32 * 1024;

interface TextResult {
  content: Array<{ type: string; text?: string }>;
  details?: unknown;
  isError?: boolean;
}

interface ToolContext {
  cwd: string;
  sessionManager: { getSessionId: () => string; getSessionFile: () => string | null };
}

const CWD = process.cwd();
const sessions = new Map<string, string>();
let dataDir: string;

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-background-jobs-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterAll(() => {
  const jobs = getBackgroundShellJobs();
  for (const sessionId of sessions.values()) jobs.killSessionJobs(sessionId);
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

function session(label: string): string {
  const existing = sessions.get(label);
  if (existing) return existing;
  const id = `session-${label}-${Math.random().toString(36).slice(2, 8)}`;
  sessions.set(label, id);
  return id;
}

function context(sessionId: string, cwd = CWD): ToolContext {
  return { cwd, sessionManager: { getSessionId: () => sessionId, getSessionFile: () => null } };
}

function toolContext(sessionId: string, cwd = CWD): ExtensionToolContext {
  return context(sessionId, cwd) as unknown as ExtensionToolContext;
}

function textOf(result: TextResult): string {
  return result.content.map((part) => part.text ?? "").join("\n");
}

function jobIdOf(result: TextResult): string {
  const match = /job-\d+/.exec(textOf(result));
  if (!match) throw new Error(`no job id in: ${textOf(result)}`);
  return match[0];
}

async function bash(params: Record<string, unknown>, sessionId: string, signal?: AbortSignal, cwd = CWD) {
  return (await createPiWorkBashTool(cwd).execute!(
    "call",
    params,
    signal,
    undefined,
    toolContext(sessionId, cwd),
  )) as TextResult;
}

async function powershell(params: Record<string, unknown>, sessionId: string, cwd = CWD) {
  return (await createPiWorkPowerShellTool(cwd).execute!(
    "call",
    params,
    undefined,
    undefined,
    toolContext(sessionId, cwd),
  )) as TextResult;
}

async function waitCommand(params: Record<string, unknown>, sessionId: string, signal?: AbortSignal) {
  return await waitCommandTool.execute!("call", params, signal, undefined, toolContext(sessionId));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("bash hands a slow command off to the background", () => {
  it("hands off instead of failing when the synchronous wait elapses", async () => {
    const result = await bash(
      { command: "echo started; sleep 5", timeout: 0.2, description: "slow" },
      session("handoff"),
    );

    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).toContain("started");
    expect(text).toContain("job-1");
    expect(text).toContain("wait_command");
    expect(text).not.toContain("124");
    expect(text).not.toMatch(/timed out/i);
  });

  it("keeps the command running and collects output plus exit code through wait_command", async () => {
    const sessionId = session("collect");
    const handed = await bash(
      { command: "sleep 0.4; echo done; exit 3", timeout: 0.1, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);

    const finished = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);
    const again = await waitCommand({ job_id: jobId, timeout: 0.1 }, sessionId);

    expect(textOf(finished)).toContain("done");
    expect(finished.details).toMatchObject({ jobId, status: "exited", exitCode: 3 });
    expect(textOf(again)).toMatch(/no new output/i);
    expect(again.details).toMatchObject({ jobId, status: "exited", exitCode: 3 });
  });

  it("waits for the job to exit instead of returning as soon as output arrives", async () => {
    const sessionId = session("wait-exit");
    const handed = await bash(
      { command: "sleep 0.1; printf early; sleep 0.5; exit 4", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);

    const started = Date.now();
    const waited = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);

    expect(Date.now() - started).toBeGreaterThanOrEqual(450);
    expect(textOf(waited)).toContain("early");
    expect(waited.details).toMatchObject({ jobId, status: "exited", exitCode: 4 });
  });

  it("stops waiting when the call is aborted and keeps what it already has", async () => {
    const sessionId = session("wait-abort");
    const handed = await bash(
      { command: "sleep 0.15; printf first; sleep 30", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);
    const controller = new AbortController();

    const pending = waitCommand({ job_id: jobId, timeout: 600 }, sessionId, controller.signal);
    setTimeout(() => controller.abort(), 300);
    const waited = await pending;

    expect(textOf(waited)).toContain("first");
    expect(waited.details).toMatchObject({ jobId, status: "running" });
    await waitCommand({ job_id: jobId, cancel: true }, sessionId);
  });

  it("reads new output only once, and keeps the result readable after the job exited", async () => {
    const sessionId = session("cursor");
    const handed = await bash({ command: "sleep 0.2; echo first", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const first = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);
    const second = await waitCommand({ job_id: jobId, timeout: 0.1 }, sessionId);

    expect(textOf(first)).toContain("first");
    expect(textOf(second)).not.toContain("first");
    expect(second.details).toMatchObject({ jobId, status: "exited", exitCode: 0 });
  });

  it("returns at once when the timeout is zero", async () => {
    const sessionId = session("running");
    const handed = await bash({ command: "sleep 1.5", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const started = Date.now();
    const waited = await waitCommand({ job_id: jobId, timeout: 0 }, sessionId);

    expect(Date.now() - started).toBeLessThan(1000);
    expect(waited.details).toMatchObject({ jobId, status: "running", exitCode: null });
  });

  it("does not hand off a command that ends inside the synchronous wait", async () => {
    const result = await bash({ command: "echo hi", timeout: 5, description: "fast" }, session("inline"));

    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("hi");
    expect(textOf(result)).not.toContain("job-");
  });

  it("keeps output that looks like the SDK status line intact", async () => {
    const result = await bash(
      { command: "printf 'log\\n\\nCommand exited with code 124'; sleep 5", timeout: 0.2, description: "slow" },
      session("statusline"),
    );
    const text = textOf(result);

    expect(result.isError).toBeFalsy();
    expect(text).toContain("Command exited with code 124");
    expect(text).toMatch(/handed off to background job job-\d+/);
  });

  it("hands the output produced before the handover over to the job file", async () => {
    const sessionId = session("captured");
    const handed = await bash(
      { command: "printf early; sleep 0.3; printf late; sleep 5", timeout: 0.15, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);
    const job = getBackgroundShellJobs().get(sessionId, jobId)!;

    expect(textOf(handed)).toContain("early");
    expect(readFileSync(job.outputFile, "utf8")).toContain("early");

    const polled = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);

    expect(textOf(polled)).toContain("late");
    expect(textOf(polled)).not.toContain("early");
    expect(readFileSync(job.outputFile, "utf8")).toContain("late");
  });

  it("hands off after the default synchronous wait when no timeout is given", async () => {
    setCommandSyncWaitSecondsForTests(0.05);
    try {
      const result = await bash({ command: "sleep 1", description: "slow" }, session("default"));

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain("job-1");
      expect(textOf(result)).toMatch(/still running/i);
    } finally {
      setCommandSyncWaitSecondsForTests(null);
    }
  });
});

describe("bash keeps abort and spawn failures immediate", () => {
  it("kills the command on abort without leaving a job behind", async () => {
    const sessionId = session("abort");
    const controller = new AbortController();
    const running = bash({ command: "sleep 5", timeout: 30, description: "slow" }, sessionId, controller.signal);
    const settled = running.catch((error: Error) => error);

    await sleep(100);
    controller.abort();
    const failure = await settled;

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/abort/i);

    const handed = await bash({ command: "sleep 5", timeout: 0.05, description: "slow" }, sessionId);
    expect(textOf(handed)).toContain("job-1");
  });

  it("reports a missing working directory immediately instead of creating a job", async () => {
    const missing = `${CWD}/does-not-exist-${Date.now()}`;

    await expect(
      bash({ command: "echo hi", timeout: 0.05, description: "x" }, session("spawn"), undefined, missing),
    ).rejects.toThrow(/Working directory does not exist/);
  });

  it("kills the command instead of handing it off when the call has no session", async () => {
    const failure = await createPiWorkBashTool(CWD).execute!(
      "call",
      { command: "sleep 5", timeout: 0.05, description: "slow" },
      undefined,
      undefined,
      undefined as unknown as ExtensionToolContext,
    ).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/timed out after/i);
    expect((failure as Error).message).not.toContain("wait_command");
    expect(getBackgroundShellJobs().list("")).toEqual([]);
  });

  it("applies the same spawn failure rule to powershell", async () => {
    const missing = `${CWD}/does-not-exist-${Date.now()}`;

    await expect(
      powershell({ command: "echo hi", timeout: 0.05, description: "x" }, session("pwsh"), missing),
    ).rejects.toThrow(/Working directory does not exist/);
  });
});

describe("wait_command", () => {
  it("reports an unknown job id instead of failing the turn", async () => {
    const result = await waitCommand({ job_id: "job-99", timeout: 0.01 }, session("unknown"));

    expect(textOf(result)).toContain("job-99");
    expect(result.isError).toBeFalsy();
  });

  it("lists the session's background jobs when no job id is given", async () => {
    const owner = session("list-owner");
    const other = session("list-other");
    const first = jobIdOf(await bash({ command: "sleep 5 # alpha-job", timeout: 0.05, description: "slow" }, owner));
    await bash({ command: "sleep 5 # beta-job", timeout: 0.05, description: "slow" }, other);

    const list = await waitCommand({}, owner);
    const text = textOf(list);

    expect(text).toContain(first);
    expect(text).toContain("alpha-job");
    expect(text.match(/- job-\d+/g)).toEqual([`- ${first}`]);
    expect(text).not.toContain("beta-job");
    expect(text).toMatch(/running/);
    expect(text).toMatch(/\d+s/);
    expect(list.details).toBeUndefined();
  });

  it("says so when the session has no background jobs", async () => {
    const list = await waitCommand({}, session("list-empty"));

    expect(textOf(list)).toMatch(/no background jobs/i);
  });

  it("hands back only the output produced since the previous poll", async () => {
    const sessionId = session("increments");
    const handed = await bash(
      { command: "sleep 0.15; printf first; sleep 0.4; printf second; sleep 5", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);

    const first = await waitCommand({ job_id: jobId, timeout: 0.25 }, sessionId);
    const second = await waitCommand({ job_id: jobId, timeout: 0.6 }, sessionId);

    expect(textOf(first)).toContain("first");
    expect(textOf(first)).not.toContain("second");
    expect(textOf(second)).toContain("second");
    expect(textOf(second)).not.toContain("first");
  });

  it("waits the whole timeout and reports the job still running when nothing arrived", async () => {
    const sessionId = session("wait-full");
    const handed = await bash({ command: "sleep 3", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const started = Date.now();
    const waited = await waitCommand({ job_id: jobId, timeout: 0.3 }, sessionId);

    expect(Date.now() - started).toBeGreaterThanOrEqual(280);
    expect(textOf(waited)).toMatch(/still running/i);
    expect(waited.details).toMatchObject({ jobId, status: "running", exitCode: null });
  });

  it("returns the remaining output and the exit code on the first poll after the job finished", async () => {
    const sessionId = session("after-exit");
    const handed = await bash(
      { command: "sleep 0.2; printf tail-output; exit 7", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);
    await sleep(600);

    const polled = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);

    expect(textOf(polled)).toContain("tail-output");
    expect(polled.details).toMatchObject({ jobId, status: "exited", exitCode: 7 });
  });

  it("waits the default timeout when the parameter is omitted", async () => {
    const sessionId = session("wait-default");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = waitCommand({ job_id: jobId }, sessionId).then((result) => {
        settled = true;
        return result;
      });

      await vi.advanceTimersByTimeAsync(WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS * 1000 - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(textOf(await pending)).toMatch(/still running/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a timeout above the cap as the cap", async () => {
    const sessionId = session("wait-cap");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = waitCommand({ job_id: jobId, timeout: WAIT_COMMAND_MAX_TIMEOUT_SECONDS * 10 }, sessionId).then(
        (result) => {
          settled = true;
          return result;
        },
      );

      await vi.advanceTimersByTimeAsync(WAIT_COMMAND_MAX_TIMEOUT_SECONDS * 1000 - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(textOf(await pending)).toMatch(/still running/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("truncates a large increment and names the full output file", async () => {
    const sessionId = session("truncate");
    const handed = await bash(
      { command: "sleep 0.15; head -c 40000 /dev/zero | tr '\\0' x; sleep 0.3", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);

    const first = await waitCommand({ job_id: jobId, timeout: 5 }, sessionId);
    const firstText = textOf(first);
    const outputFile = /\/\S+\.log/.exec(firstText)?.[0];

    expect(firstText).toMatch(/truncated/i);
    expect(outputFile).toBeDefined();
    expect(statSync(outputFile!).size).toBe(40000);
    const body = firstText.split("\n").find((line) => /x{10}/.test(line)) ?? "";
    expect(body.trimEnd().length).toBe(MAX_INCREMENT_BYTES);

    const second = await waitCommand({ job_id: jobId, timeout: 0.1 }, sessionId);

    expect(textOf(second)).not.toMatch(/x{4}/);
    expect(textOf(second)).toMatch(/no new output/i);
  });

  it("does not see jobs from another session", async () => {
    const handed = await bash({ command: "sleep 1", timeout: 0.05, description: "slow" }, session("owner"));
    const jobId = jobIdOf(handed);

    const other = await waitCommand({ job_id: jobId, timeout: 0.01 }, session("intruder"));

    expect(other.details).toBeUndefined();
    expect(textOf(other)).not.toContain("running");
  });
});

function spawnDetachedTree(command: string): ChildProcess {
  return nodeSpawn("sh", ["-c", command], { detached: true, stdio: ["ignore", "ignore", "ignore"] });
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function spawnTreeWithChild(): Promise<{ child: ChildProcess; grandchildPid: number }> {
  return new Promise((resolve, reject) => {
    const child = nodeSpawn("sh", ["-c", "sleep 30 & echo $!; wait"], {
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let buffered = "";
    child.once("error", reject);
    child.stdout?.on("data", (chunk: Buffer) => {
      buffered += chunk.toString("utf8");
      const match = /(\d+)/.exec(buffered);
      if (match) resolve({ child, grandchildPid: Number(match[1]) });
    });
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number | null {
  if (code !== null) return code;
  return signal ? 128 + (osConstants.signals[signal] ?? 0) : null;
}

function trackExit(child: ChildProcess, job: BackgroundShellJob): void {
  child.once("exit", (code, signal) => job.markExited(exitCodeOf(code, signal)));
}

function fakeClock() {
  const pending = new Map<number, () => void>();
  let next = 1;
  return {
    pending,
    timers: {
      setTimeout: (callback: () => void) => {
        const handle = next++;
        pending.set(handle, callback);
        return handle;
      },
      clearTimeout: (handle: unknown) => {
        pending.delete(handle as number);
      },
    },
    fireNext(): void {
      const entry = pending.entries().next();
      if (entry.done) throw new Error("no pending timer to fire");
      pending.delete(entry.value[0]);
      entry.value[1]();
    },
  };
}

async function waitForPendingTimer(clock: ReturnType<typeof fakeClock>): Promise<void> {
  await vi.waitFor(() => expect(clock.pending.size).toBeGreaterThan(0));
}

function fireEveryTimer(pending: Map<object, () => void>): void {
  for (const [handle, callback] of [...pending]) {
    pending.delete(handle);
    callback();
  }
}

describe("wait_command cancel", () => {
  it("kills a running background command and returns its exit code without another poll", async () => {
    const sessionId = session("cancel");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const cancelled = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(cancelled.isError).toBeFalsy();
    expect(cancelled.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
    expect(textOf(cancelled)).toMatch(/cancelled/i);
  });

  it("keeps reporting the cancelled status after the job is gone", async () => {
    const sessionId = session("cancel-status");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    await waitCommand({ job_id: jobId, cancel: true }, sessionId);
    const again = await waitCommand({ job_id: jobId, timeout: 0 }, sessionId);
    const cancelAgain = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(again.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
    expect(cancelAgain.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
  });

  it("cancels a job that already exited without failing, keeping its output and exit code", async () => {
    const sessionId = session("cancel-finished");
    const handed = await bash(
      { command: "sleep 0.1; echo done; exit 4", timeout: 0.02, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);
    await vi.waitFor(async () => {
      const polled = await waitCommand({ job_id: jobId, timeout: 0 }, sessionId);
      expect(polled.details).toMatchObject({ jobId, status: "exited", exitCode: 4 });
    });

    const cancelled = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(cancelled.isError).toBeFalsy();
    expect(cancelled.details).toMatchObject({ jobId, status: "exited", exitCode: 4 });
    expect(textOf(cancelled)).toMatch(/exited with code 4/i);
  });
});

describe("cancel kills the whole process tree through the job table", () => {
  it("takes the shell and the children it spawned with it", async () => {
    const { child, grandchildPid } = await spawnTreeWithChild();
    const jobs = new BackgroundShellJobs();
    const job = jobs.registerJob({ sessionId: "tree", command: "sleep 30", cwd: CWD, pid: child.pid });
    trackExit(child, job);
    const shellPid = child.pid!;

    await jobs.cancel(job);

    expect(job.status).toBe("cancelled");
    await vi.waitFor(() => {
      expect(isAlive(shellPid)).toBe(false);
      expect(isAlive(grandchildPid)).toBe(false);
    });
    expect(job.exitCode).toBe(143);
  });

  it("escalates to SIGKILL after the grace period when the command ignores SIGTERM", async () => {
    const child = spawnDetachedTree(`trap "" TERM; while :; do sleep 1; done`);
    await sleep(200);
    const clock = fakeClock();
    const jobs = new BackgroundShellJobs({ timers: clock.timers });
    const job = jobs.registerJob({ sessionId: "stubborn", command: "ignore TERM", cwd: CWD, pid: child.pid });
    trackExit(child, job);
    const shellPid = child.pid!;

    const cancelled = jobs.cancel(job);
    await waitForPendingTimer(clock);
    await sleep(200);
    expect(isAlive(shellPid)).toBe(true);

    clock.fireNext();
    await cancelled;

    expect(job.status).toBe("cancelled");
    expect(isAlive(shellPid)).toBe(false);
    expect(job.exitCode).toBe(137);
  });

  it("returns without blocking forever when the process never goes away", async () => {
    const child = spawnDetachedTree("sleep 30");
    const clock = fakeClock();
    const jobs = new BackgroundShellJobs({
      timers: clock.timers,
      signals: { terminate: () => {}, kill: () => {} },
    });
    const job = jobs.registerJob({ sessionId: "stuck", command: "sleep 30", cwd: CWD, pid: child.pid });
    const tool = createWaitCommandTool({ jobs });

    const pending = tool.execute!("call", { job_id: job.id, cancel: true }, undefined, undefined, toolContext("stuck"));
    await waitForPendingTimer(clock);
    clock.fireNext();
    await waitForPendingTimer(clock);
    clock.fireNext();
    const result = (await pending) as TextResult;

    expect(result.details).toMatchObject({ jobId: job.id, status: "cancelled", exitCode: null });
    expect(textOf(result)).toMatch(/has not exited yet/);
    expect(textOf(result)).toMatch(/cancelled/i);
    expect(textOf(result)).not.toMatch(/still running/i);
    killTree(child);
  });

  it("unrefs the cancel waits and stops listening once they elapse", async () => {
    const unrefCalls: string[] = [];
    const pending = new Map<object, () => void>();
    const jobs = new BackgroundShellJobs({
      timers: {
        setTimeout: (callback) => {
          const handle = { unref: () => unrefCalls.push("unref") };
          pending.set(handle, callback);
          return handle;
        },
        clearTimeout: (handle) => {
          pending.delete(handle as object);
        },
      },
      signals: { terminate: () => {}, kill: () => {} },
    });
    const job = jobs.registerJob({ sessionId: "cancel-unref", command: "sleep 30", cwd: CWD });

    const cancelled = jobs.cancel(job);
    await vi.waitFor(() => expect(pending.size).toBe(1));
    expect(unrefCalls).toEqual(["unref"]);

    fireEveryTimer(pending);
    await vi.waitFor(() => expect(pending.size).toBe(1));
    expect(unrefCalls).toEqual(["unref", "unref"]);

    fireEveryTimer(pending);
    await cancelled;
    expect(pending.size).toBe(0);
  });
});

describe("background shell jobs module", () => {
  it("scopes job ids per session and counts up inside one session", () => {
    const jobs = new BackgroundShellJobs();
    const first = jobs.registerJob({ sessionId: "a", command: "sleep 1", cwd: CWD });
    const second = jobs.registerJob({ sessionId: "a", command: "sleep 1", cwd: CWD });
    const other = jobs.registerJob({ sessionId: "b", command: "sleep 1", cwd: CWD });

    expect([first.id, second.id, other.id]).toEqual(["job-1", "job-2", "job-1"]);
    expect(jobs.get("b", "job-2")).toBeUndefined();
    expect(jobs.list("a").map((job) => job.id)).toEqual(["job-1", "job-2"]);
  });

  it("hands off through an injected spawn and clock", async () => {
    const jobs = new BackgroundShellJobs();
    const timers = new Map<number, () => void>();
    let nextTimer = 1;
    let handedOffId: string | null = null;
    const stream = { on() {}, once() {}, removeListener() {}, destroy() {} };
    const child = {
      pid: 4242,
      stdout: stream,
      stderr: stream,
      stdin: null,
      on() {},
      once() {},
      removeListener() {},
      kill() {},
    };

    const operations = createBackgroundShellBashOperations({
      sessionId: "injected",
      jobs,
      spawn: (() => child) as never,
      timers: {
        setTimeout: (callback) => {
          const handle = nextTimer++;
          timers.set(handle, callback);
          return handle;
        },
        clearTimeout: (handle) => {
          timers.delete(handle as number);
        },
      },
      onHandover: (job) => {
        handedOffId = job.id;
      },
    });

    const pending = operations.exec("sleep 1", CWD, { onData: () => {}, timeout: 30 });

    await vi.waitFor(() => expect(timers.size).toBe(1));
    for (const [handle, callback] of [...timers]) {
      timers.delete(handle);
      callback();
    }

    await expect(pending).resolves.toEqual({ exitCode: 124 });
    expect(handedOffId).toBe("job-1");
    expect(jobs.get("injected", "job-1")?.status).toBe("running");
  });
});

async function cancelEveryJob(sessionId: string): Promise<void> {
  const list = await waitCommand({}, sessionId);
  for (const jobId of textOf(list).match(/job-\d+/g) ?? []) {
    await waitCommand({ job_id: jobId, cancel: true }, sessionId);
  }
}

async function fillSessionWithJobs(sessionId: string): Promise<void> {
  for (let index = 0; index < MAX_CONCURRENT_JOBS; index += 1) {
    await bash({ command: `sleep 30 # filler-${index}`, timeout: 0.05, description: "slow" }, sessionId);
  }
}

describe("per-session job limit", () => {
  it("rejects the ninth concurrent job and says how to free a slot", async () => {
    const sessionId = session("limit");
    await fillSessionWithJobs(sessionId);

    try {
      const rejection = await bash(
        { command: "sleep 30 # ninth", timeout: 0.05, description: "slow" },
        sessionId,
      ).catch((error: Error) => error);

      expect(rejection).toBeInstanceOf(Error);
      expect((rejection as Error).message).toContain(`${MAX_CONCURRENT_JOBS} background jobs`);
      expect((rejection as Error).message).toContain("wait_command");

      const list = await waitCommand({}, sessionId);
      expect(textOf(list).match(/- job-\d+/g)).toHaveLength(MAX_CONCURRENT_JOBS);
    } finally {
      await cancelEveryJob(sessionId);
    }
  });

  it("frees the slot as soon as a job is cancelled", async () => {
    const sessionId = session("limit-release");
    await fillSessionWithJobs(sessionId);

    try {
      const cancelled = await waitCommand({ job_id: "job-1", cancel: true }, sessionId);
      expect(cancelled.details).toMatchObject({ jobId: "job-1", status: "cancelled" });

      const accepted = await bash({ command: "sleep 30 # ninth", timeout: 0.05, description: "slow" }, sessionId);

      expect(accepted.isError).toBeFalsy();
      expect(textOf(accepted)).toContain("job-9");
      expect(textOf(accepted)).toContain("wait_command");
    } finally {
      await cancelEveryJob(sessionId);
    }
  });
});

function timedClock() {
  const pending = new Map<number, { dueAt: number; callback: () => void }>();
  let handle = 1;
  let now = 0;
  return {
    timers: {
      setTimeout: (callback: () => void, ms: number) => {
        const id = handle++;
        pending.set(id, { dueAt: now + ms, callback });
        return id;
      },
      clearTimeout: (id: unknown) => {
        pending.delete(id as number);
      },
    },
    advance(ms: number): void {
      now += ms;
      for (const [id, timer] of [...pending]) {
        if (timer.dueAt > now) continue;
        pending.delete(id);
        timer.callback();
      }
    },
  };
}

describe("retention of finished jobs", () => {
  it("keeps a finished job readable for ten minutes, then forgets it and deletes its file", async () => {
    const clock = timedClock();
    const jobs = new BackgroundShellJobs({ timers: clock.timers });
    const job = jobs.registerJob({ sessionId: "retention", command: "sleep 1", cwd: CWD });
    job.append(Buffer.from("tail-output"));
    job.markExited(0);
    const tool = createWaitCommandTool({ jobs });
    const poll = async (params: Record<string, unknown>) =>
      (await tool.execute!("call", params, undefined, undefined, toolContext("retention"))) as TextResult;

    const finished = await poll({ job_id: job.id, timeout: 0 });

    expect(textOf(finished)).toContain("tail-output");
    expect(finished.details).toMatchObject({ jobId: job.id, status: "exited", exitCode: 0 });

    clock.advance(JOB_RETENTION_MS - 1000);
    const stillKept = await poll({ job_id: job.id, timeout: 0 });

    expect(stillKept.details).toMatchObject({ jobId: job.id, status: "exited", exitCode: 0 });
    expect(existsSync(job.outputFile)).toBe(true);

    clock.advance(2000);
    const forgotten = await poll({ job_id: job.id, timeout: 0 });

    expect(textOf(forgotten)).toMatch(/No background job/);
    expect(forgotten.details).toBeUndefined();
    expect(existsSync(job.outputFile)).toBe(false);
    expect(jobs.list("retention")).toEqual([]);
    expect(jobs.get("retention", job.id)).toBeUndefined();
  });

  it("does not hold the process open while waiting to clean a finished job", () => {
    const unrefCalls: string[] = [];
    const jobs = new BackgroundShellJobs({
      timers: {
        setTimeout: () => ({ unref: () => unrefCalls.push("unref") }),
        clearTimeout: () => {},
      },
    });
    const job = jobs.registerJob({ sessionId: "retention-unref", command: "sleep 1", cwd: CWD });

    job.markExited(0);

    expect(unrefCalls).toEqual(["unref"]);
  });
});

describe("deleting a session kills its background jobs", () => {
  it("kills that session's jobs and leaves other sessions running", async () => {
    const { child: doomed, grandchildPid } = await spawnTreeWithChild();
    const { child: kept } = await spawnTreeWithChild();
    const jobs = new BackgroundShellJobs();
    const doomedJob = jobs.registerJob({ sessionId: "deleted", command: "sleep 30", cwd: CWD, pid: doomed.pid });
    const keptJob = jobs.registerJob({ sessionId: "kept", command: "sleep 30", cwd: CWD, pid: kept.pid });
    trackExit(doomed, doomedJob);
    trackExit(kept, keptJob);

    jobs.killSessionJobs("deleted");

    await vi.waitFor(() => expect(isAlive(doomed.pid!)).toBe(false));
    await vi.waitFor(() => expect(isAlive(grandchildPid)).toBe(false));
    expect(isAlive(kept.pid!)).toBe(true);
    expect(jobs.list("deleted")).toEqual([]);
    expect(jobs.list("kept").map((job) => job.id)).toEqual([keptJob.id]);

    const reused = jobs.registerJob({ sessionId: "deleted", command: "sleep 1", cwd: CWD });
    expect(reused.id).toBe("job-1");
    jobs.killSessionJobs("deleted");

    jobs.killSessionJobs("kept");
    await keptJob.exited();
  });
});

describe("deleting a session through the session API", () => {
  it("kills that session's running jobs and leaves other sessions alone", async () => {
    const { deleteSession } = await import("@/lib/server/sessions/mutations");
    const { cacheSessionPath } = await import("@/lib/server/sessions/reader");
    const sessionId = session("deleted-session");
    const otherSessionId = session("surviving-session");
    const doomedId = jobIdOf(
      await bash({ command: "sleep 30 # doomed", timeout: 0.05, description: "slow" }, sessionId),
    );
    const keptId = jobIdOf(
      await bash({ command: "sleep 30 # kept", timeout: 0.05, description: "slow" }, otherSessionId),
    );
    const doomedPid = getBackgroundShellJobs().get(sessionId, doomedId)!.pid!;
    const keptPid = getBackgroundShellJobs().get(otherSessionId, keptId)!.pid!;
    const filePath = join(dataDir, `${sessionId}.jsonl`);
    writeFileSync(filePath, `${JSON.stringify({ type: "session", id: sessionId, cwd: CWD })}\n`, "utf8");
    cacheSessionPath(sessionId, filePath);

    try {
      const result = await deleteSession(sessionId, () => {});

      expect(result).not.toBeNull();
      await vi.waitFor(() => expect(isAlive(doomedPid)).toBe(false));
      expect(isAlive(keptPid)).toBe(true);
      expect(textOf(await waitCommand({ job_id: doomedId, timeout: 0 }, sessionId))).toMatch(/No background job/);
    } finally {
      await waitCommand({ job_id: keptId, cancel: true }, otherSessionId);
    }
  });
});
