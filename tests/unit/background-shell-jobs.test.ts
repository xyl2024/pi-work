import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { constants as osConstants } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { statSync } from "node:fs";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "@/lib/server/pi-shell-tools";
import { createWaitCommandTool, waitCommandTool } from "@/lib/server/wait-command-tool";
import { WAIT_COMMAND_DEFAULT_WAIT_MS, WAIT_COMMAND_MAX_WAIT_MS } from "@/lib/shared/wait-command-tool-types";
import {
  BackgroundShellJobs,
  createBackgroundShellBashOperations,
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
  return (await createPiWorkBashTool(cwd).execute!("call", params, signal, undefined, toolContext(sessionId, cwd))) as TextResult;
}

async function powershell(params: Record<string, unknown>, sessionId: string, cwd = CWD) {
  return (await createPiWorkPowerShellTool(cwd).execute!("call", params, undefined, undefined, toolContext(sessionId, cwd))) as TextResult;
}

async function waitCommand(params: Record<string, unknown>, sessionId: string) {
  return await waitCommandTool.execute!("call", params, undefined, undefined, toolContext(sessionId));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("bash hands a slow command off to the background", () => {
  it("hands off instead of failing when the synchronous wait elapses", async () => {
    const result = await bash({ command: "echo started; sleep 5", timeout: 0.2, description: "slow" }, session("handoff"));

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
    const handed = await bash({ command: "sleep 0.4; echo done; exit 3", timeout: 0.1, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const withOutput = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);
    const finished = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);

    expect(textOf(withOutput)).toContain("done");
    expect(finished.details).toMatchObject({ jobId, status: "exited", exitCode: 3 });
  });

  it("reads new output only once, and keeps the result readable after the job exited", async () => {
    const sessionId = session("cursor");
    const handed = await bash({ command: "sleep 0.2; echo first", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const first = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);
    const second = await waitCommand({ job_id: jobId, wait_ms: 100 }, sessionId);

    expect(textOf(first)).toContain("first");
    expect(textOf(second)).not.toContain("first");
    expect(second.details).toMatchObject({ jobId, status: "exited", exitCode: 0 });
  });

  it("returns without waiting when the job is still running and produced nothing", async () => {
    const sessionId = session("running");
    const handed = await bash({ command: "sleep 1.5", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const started = Date.now();
    const waited = await waitCommand({ job_id: jobId, wait_ms: 0 }, sessionId);

    expect(Date.now() - started).toBeLessThan(1000);
    expect(waited.details).toMatchObject({ jobId, status: "running", exitCode: null });
  });

  it("does not hand off a command that ends inside the synchronous wait", async () => {
    const result = await bash({ command: "echo hi", timeout: 5, description: "fast" }, session("inline"));

    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("hi");
    expect(textOf(result)).not.toContain("job-");
  });

  it("hands off after the default synchronous wait when no timeout is given", async () => {
    setCommandSyncWaitSecondsForTests(0.05);
    try {
      const result = await bash({ command: "sleep 1", description: "slow" }, session("default"));

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain("job-1");
      expect(textOf(result)).toMatch(/still running/);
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

  it("applies the same spawn failure rule to powershell", async () => {
    const missing = `${CWD}/does-not-exist-${Date.now()}`;

    await expect(powershell({ command: "echo hi", timeout: 0.05, description: "x" }, session("pwsh"), missing)).rejects.toThrow(
      /Working directory does not exist/,
    );
  });
});

describe("wait_command", () => {
  it("reports an unknown job id instead of failing the turn", async () => {
    const result = await waitCommand({ job_id: "job-99", wait_ms: 10 }, session("unknown"));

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

    const first = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);
    const second = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);

    expect(textOf(first)).toContain("first");
    expect(textOf(first)).not.toContain("second");
    expect(textOf(second)).toContain("second");
    expect(textOf(second)).not.toContain("first");
  });

  it("waits the whole wait_ms and reports the job still running when nothing arrived", async () => {
    const sessionId = session("wait-full");
    const handed = await bash({ command: "sleep 3", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const started = Date.now();
    const waited = await waitCommand({ job_id: jobId, wait_ms: 300 }, sessionId);

    expect(Date.now() - started).toBeGreaterThanOrEqual(280);
    expect(textOf(waited)).toMatch(/still running/);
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

    const polled = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);

    expect(textOf(polled)).toContain("tail-output");
    expect(polled.details).toMatchObject({ jobId, status: "exited", exitCode: 7 });
  });

  it("waits the default wait_ms when the parameter is omitted", async () => {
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

      await vi.advanceTimersByTimeAsync(WAIT_COMMAND_DEFAULT_WAIT_MS - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(textOf(await pending)).toMatch(/still running/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a wait_ms above the cap as the cap", async () => {
    const sessionId = session("wait-cap");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = waitCommand({ job_id: jobId, wait_ms: WAIT_COMMAND_MAX_WAIT_MS * 10 }, sessionId).then((result) => {
        settled = true;
        return result;
      });

      await vi.advanceTimersByTimeAsync(WAIT_COMMAND_MAX_WAIT_MS - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(textOf(await pending)).toMatch(/still running/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("truncates a large increment and names the full output file", async () => {
    const sessionId = session("truncate");
    const handed = await bash(
      { command: "sleep 0.15; head -c 40000 /dev/zero | tr '\\0' x; sleep 5", timeout: 0.05, description: "slow" },
      sessionId,
    );
    const jobId = jobIdOf(handed);

    const first = await waitCommand({ job_id: jobId, wait_ms: 5000 }, sessionId);
    const firstText = textOf(first);
    const outputFile = /\/\S+\.log/.exec(firstText)?.[0];

    expect(firstText).toMatch(/truncated/i);
    expect(outputFile).toBeDefined();
    expect(statSync(outputFile!).size).toBe(40000);
    expect(firstText.match(/x/g)?.length).toBe(MAX_INCREMENT_BYTES);

    const second = await waitCommand({ job_id: jobId, wait_ms: 100 }, sessionId);

    expect(textOf(second)).not.toMatch(/x{4}/);
    expect(textOf(second)).toMatch(/no new output/i);
  });

  it("does not see jobs from another session", async () => {
    const handed = await bash({ command: "sleep 1", timeout: 0.05, description: "slow" }, session("owner"));
    const jobId = jobIdOf(handed);

    const other = await waitCommand({ job_id: jobId, wait_ms: 10 }, session("intruder"));

    expect(other.details).toBeUndefined();
    expect(textOf(other)).not.toContain("running");
  });
});

function spawnDetachedTree(command: string): ChildProcess {
  return nodeSpawn("sh", ["-c", command], { detached: true, stdio: ["ignore", "ignore", "ignore"] });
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

describe("wait_command cancel", () => {
  it("kills a running background command and returns its exit code without another poll", async () => {
    const sessionId = session("cancel");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    const cancelled = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(cancelled.isError).toBeFalsy();
    expect(cancelled.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
    expect(textOf(cancelled)).toContain("cancelled");
  });

  it("keeps reporting the cancelled status after the job is gone", async () => {
    const sessionId = session("cancel-status");
    const handed = await bash({ command: "sleep 30", timeout: 0.05, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);

    await waitCommand({ job_id: jobId, cancel: true }, sessionId);
    const again = await waitCommand({ job_id: jobId, wait_ms: 0 }, sessionId);
    const cancelAgain = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(again.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
    expect(cancelAgain.details).toMatchObject({ jobId, status: "cancelled", exitCode: 143 });
  });

  it("cancels a job that already exited without failing, keeping its output and exit code", async () => {
    const sessionId = session("cancel-finished");
    const handed = await bash({ command: "sleep 0.1; echo done; exit 4", timeout: 0.02, description: "slow" }, sessionId);
    const jobId = jobIdOf(handed);
    await vi.waitFor(async () => {
      const polled = await waitCommand({ job_id: jobId, wait_ms: 0 }, sessionId);
      expect(polled.details).toMatchObject({ jobId, status: "exited", exitCode: 4 });
    });

    const cancelled = await waitCommand({ job_id: jobId, cancel: true }, sessionId);

    expect(cancelled.isError).toBeFalsy();
    expect(cancelled.details).toMatchObject({ jobId, status: "exited", exitCode: 4 });
    expect(textOf(cancelled)).toContain("exited with code 4");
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
    expect(isAlive(shellPid)).toBe(false);
    expect(isAlive(grandchildPid)).toBe(false);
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
    child.kill("SIGKILL");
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
