import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import { access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { constants as osConstants, tmpdir } from "node:os";
import { join, win32 } from "node:path";
import {
  getPowerShellConfig,
  getShellConfig,
  SHELL_COMMAND_ENV_VAR,
  type BashOperations,
  type ShellConfig,
} from "@earendil-works/pi-coding-agent";
import type { BackgroundCommandStatus } from "@/lib/shared/wait-command-tool-types";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import {
  confineCommand,
  getSandboxBackends,
  type SandboxBackends,
  type SandboxEnforcement,
  type ShellArgv,
} from "@/lib/server/sandbox/backend";
import {
  classifySandboxStderr,
  sandboxBackendFailedMessage,
  sandboxDenialReport,
  sandboxHandedOffReport,
  sandboxRefusalReport,
  type SandboxCallReport,
} from "@/lib/server/sandbox/outcome";
import { resolveSandboxPolicy, type ResolvedSandboxPolicy } from "@/lib/server/sandbox/policy";
import { announceBackgroundJobs } from "@/lib/server/agent-host/global-signal";
import { backgroundJobsSnapshot } from "@/lib/server/background-jobs-status";

export const COMMAND_SYNC_WAIT_SECONDS = 120;
export const HANDOVER_EXIT_CODE = 124;
export const MAX_INCREMENT_BYTES = 32 * 1024;
export const CANCEL_GRACE_MS = 5000;
export const CANCEL_SETTLE_MS = 2000;
export const MAX_CONCURRENT_JOBS = 8;
export const JOB_RETENTION_MS = 10 * 60 * 1000;

const MAX_SYNC_WAIT_MS = 2_147_483_647;
const SANDBOX_REFUSAL_EXIT_CODE = 126;
const STDERR_TAIL_BYTES = 8 * 1024;
const BACKEND_FAILURE_REASON_CHARS = 300;
const EXIT_STDIO_GRACE_MS = 100;
const POWERSHELL_UTF8_PREFIX = "try { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8 } catch {}\n";
const WINDOWS_POWERSHELL_EXIT_SUFFIX =
  '\n;\nif ($?) { exit 0 }\nif (($LASTEXITCODE -eq 0) -and ("$($Error[0].FullyQualifiedErrorId)" -like "NativeCommandError*")) { exit 0 }\nexit 1';

export interface BackgroundShellTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type ShellSpawn = (
  command: string,
  args: readonly string[],
  options: Parameters<typeof nodeSpawn>[2],
) => ChildProcess;

export interface BackgroundShellSignals {
  terminate(pid: number | undefined): void;
  kill(pid: number | undefined): void;
}

export interface BackgroundJobsChange {
  sessionId: string;
  cwd: string;
  jobs: readonly BackgroundShellJob[];
}

export interface BackgroundShellJobsOptions {
  timers?: BackgroundShellTimers;
  signals?: BackgroundShellSignals;
  onChange?: (change: BackgroundJobsChange) => void;
}

export class BackgroundJobLimitError extends Error {
  constructor(limit: number) {
    super(
      `Background job limit reached: this session already has ${limit} background jobs running, so the command was stopped instead of being handed off. Poll or cancel those jobs with wait_command, then run this command again.`,
    );
    this.name = "BackgroundJobLimitError";
  }
}

export class BackgroundShellJob {
  readonly id: string;
  readonly sessionId: string;
  readonly command: string;
  readonly cwd: string;
  readonly startedAt: number;
  readonly outputFile: string;
  readonly pid: number | undefined;
  readonly sandbox: ResolvedSandboxPolicy | null;
  readonly sandboxEnforcement: SandboxEnforcement;
  status: BackgroundCommandStatus = "running";
  exitCode: number | null = null;
  endedAt: number | null = null;
  private ended = false;
  private cancelRequested = false;
  private sandboxVerdict: SandboxCallReport | null = null;
  private released = false;
  private unreadCursor = 0;
  private readonly exitWaiters = new Set<() => void>();

  constructor(input: {
    id: string;
    sessionId: string;
    command: string;
    cwd: string;
    startedAt: number;
    outputFile: string;
    pid: number | undefined;
    sandbox?: ResolvedSandboxPolicy | null;
    sandboxEnforcement?: SandboxEnforcement;
  }) {
    this.id = input.id;
    this.sessionId = input.sessionId;
    this.command = input.command;
    this.cwd = input.cwd;
    this.startedAt = input.startedAt;
    this.outputFile = input.outputFile;
    this.pid = input.pid;
    this.sandbox = input.sandbox ?? null;
    this.sandboxEnforcement = input.sandboxEnforcement ?? "none";
  }

  sandboxReport(): SandboxCallReport | null {
    if (this.sandboxVerdict !== null) return this.sandboxVerdict;
    return this.sandbox ? sandboxHandedOffReport(this.sandbox, this.sandboxEnforcement) : null;
  }

  recordSandboxReport(report: SandboxCallReport): void {
    this.sandboxVerdict = report;
  }

  get hasEnded(): boolean {
    return this.ended;
  }

  get isActive(): boolean {
    return !this.ended && this.status !== "cancelled";
  }

  release(): void {
    this.released = true;
  }

  append(chunk: Buffer): void {
    if (this.ended || this.released) return;
    appendFileSync(this.outputFile, chunk);
  }

  adopt(captured: readonly Buffer[]): void {
    if (this.ended || this.released || captured.length === 0) return;
    appendFileSync(this.outputFile, Buffer.concat(captured));
    this.unreadCursor = captured.reduce((total, chunk) => total + chunk.length, 0);
  }

  markExited(exitCode: number | null): void {
    if (this.ended) return;
    this.ended = true;
    this.exitCode = exitCode;
    this.endedAt = Date.now();
    if (!this.cancelRequested) this.status = "exited";
    this.wake(this.exitWaiters);
  }

  requestCancel(): boolean {
    if (this.ended || this.cancelRequested) return false;
    this.cancelRequested = true;
    this.status = "cancelled";
    return true;
  }

  onExit(listener: () => void): () => void {
    this.exitWaiters.add(listener);
    return () => {
      this.exitWaiters.delete(listener);
    };
  }

  exited(): Promise<void> {
    if (this.ended) return Promise.resolve();
    return new Promise((resolve) => this.exitWaiters.add(resolve));
  }

  takeUnreadIncrement(): { text: string; truncated: boolean } {
    const unread = this.readUnread();
    if (unread.length <= MAX_INCREMENT_BYTES) return { text: unread.toString("utf8"), truncated: false };
    return { text: trimPartialUtf8(unread.subarray(0, MAX_INCREMENT_BYTES)).toString("utf8"), truncated: true };
  }

  readOutputTail(maxBytes: number): { text: string; truncated: boolean } {
    if (!existsSync(this.outputFile)) return { text: "", truncated: false };
    const contents = readFileSync(this.outputFile);
    if (contents.length <= maxBytes) return { text: contents.toString("utf8"), truncated: false };
    return {
      text: trimLeadingPartialUtf8(contents.subarray(contents.length - maxBytes)).toString("utf8"),
      truncated: true,
    };
  }

  private readUnread(): Buffer {
    const contents = existsSync(this.outputFile) ? readFileSync(this.outputFile) : Buffer.alloc(0);
    const unread = contents.subarray(this.unreadCursor);
    this.unreadCursor = contents.length;
    return unread;
  }

  private wake(waiters: Set<() => void>): void {
    for (const waiter of [...waiters]) {
      waiters.delete(waiter);
      waiter();
    }
  }
}

function trimPartialUtf8(buffer: Buffer): Buffer {
  let leadIndex = buffer.length - 1;
  while (leadIndex >= 0 && buffer.length - leadIndex <= 4 && (buffer[leadIndex] & 0xc0) === 0x80) leadIndex -= 1;
  if (leadIndex < 0) return buffer;
  const lead = buffer[leadIndex];
  const expected = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
  return buffer.length - leadIndex >= expected ? buffer : buffer.subarray(0, leadIndex);
}

function trimLeadingPartialUtf8(buffer: Buffer): Buffer {
  let index = 0;
  while (index < buffer.length && index < 3 && (buffer[index] & 0xc0) === 0x80) index += 1;
  return index === 0 ? buffer : buffer.subarray(index);
}

export class BackgroundShellJobs {
  private readonly sessions = new Map<string, { nextIndex: number; jobs: Map<string, BackgroundShellJob> }>();
  private readonly retentionTimers = new Map<BackgroundShellJob, unknown>();
  private readonly timers: BackgroundShellTimers;
  private readonly signals: BackgroundShellSignals;
  private readonly onChange: ((change: BackgroundJobsChange) => void) | null;

  constructor(options: BackgroundShellJobsOptions = {}) {
    this.timers = options.timers ?? defaultTimers;
    this.signals = options.signals ?? defaultSignals;
    this.onChange = options.onChange ?? null;
  }

  registerJob(input: {
    sessionId: string;
    command: string;
    cwd: string;
    pid?: number;
    captured?: readonly Buffer[];
    sandbox?: ResolvedSandboxPolicy | null;
    sandboxEnforcement?: SandboxEnforcement;
  }): BackgroundShellJob {
    const session = this.sessionOf(input.sessionId);
    if (this.activeCount(session) >= MAX_CONCURRENT_JOBS) throw new BackgroundJobLimitError(MAX_CONCURRENT_JOBS);
    const id = `job-${session.nextIndex++}`;
    const job = new BackgroundShellJob({
      id,
      sessionId: input.sessionId,
      command: input.command,
      cwd: input.cwd,
      startedAt: Date.now(),
      outputFile: join(tmpdir(), `pi-work-${id}-${randomBytes(8).toString("hex")}.log`),
      pid: input.pid,
      sandbox: input.sandbox ?? null,
      sandboxEnforcement: input.sandboxEnforcement,
    });
    session.jobs.set(id, job);
    job.adopt(input.captured ?? []);
    job.onExit(() => {
      this.scheduleRetention(job);
      this.emitChange(job);
    });
    this.emitChange(job);
    return job;
  }

  get(sessionId: string, jobId: string): BackgroundShellJob | undefined {
    return this.sessions.get(sessionId)?.jobs.get(jobId);
  }

  runningCount(sessionId?: string): number {
    const sessions =
      sessionId === undefined
        ? [...this.sessions.values()]
        : [this.sessions.get(sessionId)].filter((session) => session !== undefined);
    let running = 0;
    for (const session of sessions) {
      for (const job of session.jobs.values()) if (job.isActive) running += 1;
    }
    return running;
  }

  list(sessionId: string): BackgroundShellJob[] {
    return [...(this.sessions.get(sessionId)?.jobs.values() ?? [])];
  }

  async cancel(job: BackgroundShellJob): Promise<void> {
    if (!job.requestCancel()) return;
    this.emitChange(job);
    this.signals.terminate(job.pid);
    if (await this.waitForExit(job, CANCEL_GRACE_MS)) return;
    this.signals.kill(job.pid);
    await this.waitForExit(job, CANCEL_SETTLE_MS);
  }

  killSessionJobs(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    const last = [...session.jobs.values()].at(-1);
    for (const job of [...session.jobs.values()]) {
      if (!job.hasEnded) {
        job.requestCancel();
        this.signals.kill(job.pid);
      }
      this.forget(job);
    }
    this.sessions.delete(sessionId);
    if (last) this.emitChange(last);
  }

  private activeCount(session: { jobs: Map<string, BackgroundShellJob> }): number {
    let active = 0;
    for (const job of session.jobs.values()) if (job.isActive) active += 1;
    return active;
  }

  private scheduleRetention(job: BackgroundShellJob): void {
    this.retentionTimers.set(
      job,
      armTimer(
        this.timers,
        () => {
          this.forget(job);
          this.emitChange(job);
        },
        JOB_RETENTION_MS,
      ),
    );
  }

  private emitChange(job: BackgroundShellJob): void {
    if (!this.onChange) return;
    this.onChange({ sessionId: job.sessionId, cwd: job.cwd, jobs: this.list(job.sessionId) });
  }

  private forget(job: BackgroundShellJob): void {
    const handle = this.retentionTimers.get(job);
    if (handle !== undefined) {
      this.timers.clearTimeout(handle);
      this.retentionTimers.delete(job);
    }
    job.release();
    try {
      unlinkSync(job.outputFile);
    } catch {}
    this.sessions.get(job.sessionId)?.jobs.delete(job.id);
  }

  private waitForExit(job: BackgroundShellJob, ms: number): Promise<boolean> {
    if (job.hasEnded) return Promise.resolve(true);
    return new Promise((resolve) => {
      let stopListening = (): void => {};
      const handle = armTimer(
        this.timers,
        () => {
          stopListening();
          resolve(false);
        },
        ms,
      );
      stopListening = job.onExit(() => {
        this.timers.clearTimeout(handle);
        resolve(true);
      });
    });
  }

  private sessionOf(sessionId: string): { nextIndex: number; jobs: Map<string, BackgroundShellJob> } {
    const existing = this.sessions.get(sessionId);
    if (existing) return existing;
    const created = { nextIndex: 1, jobs: new Map<string, BackgroundShellJob>() };
    this.sessions.set(sessionId, created);
    return created;
  }
}

let sharedJobs: BackgroundShellJobs | null = null;

export function getBackgroundShellJobs(): BackgroundShellJobs {
  sharedJobs ??= new BackgroundShellJobs({
    onChange: (change) => announceBackgroundJobs(backgroundJobsSnapshot(change.sessionId, change.cwd, change.jobs)),
  });
  return sharedJobs;
}

export function killBackgroundJobsForSession(sessionId: string): void {
  getBackgroundShellJobs().killSessionJobs(sessionId);
}

function armTimer(timers: BackgroundShellTimers, callback: () => void, ms: number): unknown {
  const handle = timers.setTimeout(callback, ms) as { unref?: () => void } | undefined;
  handle?.unref?.();
  return handle;
}

export interface BackgroundShellOperationsOptions {
  sessionId: string | null;
  onHandover?: (job: BackgroundShellJob) => void;
  jobs?: BackgroundShellJobs;
  spawn?: ShellSpawn;
  timers?: BackgroundShellTimers;
  sandbox?: () => SandboxPolicy | null;
  sandboxBackends?: SandboxBackends;
  onSandbox?: (report: SandboxCallReport) => void;
}

type ShellPlan = ShellConfig;

type ShellResolver = () => { plan: ShellPlan; transformCommand: (command: string) => string };

const defaultTimers: BackgroundShellTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const resolveBash: ShellResolver = () => ({ plan: getShellConfig(), transformCommand: (command) => command });

const resolvePowerShell: ShellResolver = () => {
  const plan = getPowerShellConfig();
  return {
    plan,
    transformCommand: (command) => {
      const suffix =
        win32.basename(plan.shell).toLowerCase() === "powershell.exe" && !command.endsWith("`")
          ? WINDOWS_POWERSHELL_EXIT_SUFFIX
          : "";
      return `${POWERSHELL_UTF8_PREFIX}${command}${suffix}`;
    },
  };
};

export function createBackgroundShellBashOperations(options: BackgroundShellOperationsOptions): BashOperations {
  return shellOperations("bash", resolveBash, options);
}

export function createBackgroundShellPowerShellOperations(options: BackgroundShellOperationsOptions): BashOperations {
  return shellOperations("PowerShell", resolvePowerShell, options);
}

function shellOperations(
  shellName: string,
  resolveShell: ShellResolver,
  options: BackgroundShellOperationsOptions,
): BashOperations {
  return {
    exec: (command, cwd, shellOptions) =>
      execInShell({
        shellName,
        resolveShell,
        command,
        cwd,
        onData: shellOptions.onData,
        signal: shellOptions.signal,
        timeout: shellOptions.timeout,
        env: shellOptions.env,
        options,
      }),
  };
}

async function execInShell(input: {
  shellName: string;
  resolveShell: ShellResolver;
  command: string;
  cwd: string;
  onData: (data: Buffer) => void;
  signal: AbortSignal | undefined;
  timeout: number | undefined;
  env: NodeJS.ProcessEnv | undefined;
  options: BackgroundShellOperationsOptions;
}): Promise<{ exitCode: number | null }> {
  if (input.signal?.aborted) throw new Error("aborted");

  const syncWaitMs = resolveSyncWaitMs(input.timeout);
  try {
    await access(input.cwd, fsConstants.F_OK);
  } catch {
    throw new Error(`Working directory does not exist: ${input.cwd}\nCannot execute ${input.shellName} commands.`);
  }

  const jobs = input.options.jobs ?? getBackgroundShellJobs();
  const timers = input.options.timers ?? defaultTimers;
  const spawnChild = input.options.spawn ?? (nodeSpawn as ShellSpawn);
  const { plan, transformCommand } = input.resolveShell();
  const commandText = transformCommand(input.command);
  const fromStdin = plan.commandTransport === "stdin";
  const fromEnv = plan.commandTransport === "env";
  const sandboxPolicy = input.options.sandbox?.() ?? null;
  const resolvedSandbox = sandboxPolicy ? resolveSandboxPolicy(sandboxPolicy, input.cwd) : null;
  const commandInArgv = !fromStdin && !fromEnv;
  let invocation: ShellArgv = commandInArgv
    ? { command: plan.shell, args: [...plan.args, commandText] }
    : { command: plan.shell, args: plan.args };
  let backend: string | null = null;
  let enforcement: SandboxEnforcement = "none";
  if (resolvedSandbox) {
    const confined = await confineCommand(
      invocation,
      resolvedSandbox,
      input.options.sandboxBackends ?? getSandboxBackends(),
    );
    if (confined.kind !== "confined") {
      input.options.onSandbox?.(sandboxRefusalReport(resolvedSandbox.mode, confined));
      return { exitCode: SANDBOX_REFUSAL_EXIT_CODE };
    }
    invocation = { command: confined.argv.command, args: confined.argv.args };
    backend = confined.backend;
    enforcement = confined.argv.enforcement;
  }
  const child = spawnChild(invocation.command, invocation.args, {
    cwd: input.cwd,
    detached: process.platform !== "win32",
    env: fromEnv ? { ...(input.env ?? process.env), [SHELL_COMMAND_ENV_VAR]: commandText } : input.env,
    stdio: [fromStdin ? "pipe" : "ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  if (fromStdin) {
    child.stdin?.on("error", () => {});
    child.stdin?.end(commandText);
  }

  let job: BackgroundShellJob | null = null;
  const captured: Buffer[] = [];

  const handleChildData = (data: Buffer): void => {
    if (job) {
      job.append(data);
      return;
    }
    captured.push(data);
    input.onData(data);
  };
  const stderrTail = createStderrTail();
  child.stdout?.on("data", handleChildData);
  child.stderr?.on("data", handleChildData);
  child.stderr?.on("data", (data: Buffer) => stderrTail.push(data));

  return new Promise<{ exitCode: number | null }>((resolve, reject) => {
    let settled = false;
    let deadline: unknown;
    let onAbort: (() => void) | null = null;

    const detach = (): void => {
      if (deadline !== undefined) {
        timers.clearTimeout(deadline);
        deadline = undefined;
      }
      if (onAbort && input.signal) input.signal.removeEventListener("abort", onAbort);
    };
    const succeed = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      detach();
      resolve({ exitCode });
    };
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      detach();
      reject(error);
    };

    onAbort = () => {
      killShellProcessTree(child.pid, "SIGKILL");
      fail(new Error("aborted"));
    };

    deadline = timers.setTimeout(() => {
      if (settled) return;
      const sessionId = input.options.sessionId;
      if (sessionId === null) {
        killShellProcessTree(child.pid, "SIGKILL");
        fail(new Error(`timeout:${syncWaitMs / 1000}`));
        return;
      }
      try {
        job = jobs.registerJob({
          sessionId,
          command: input.command,
          cwd: input.cwd,
          pid: child.pid,
          captured,
          sandbox: resolvedSandbox,
          sandboxEnforcement: enforcement,
        });
      } catch (error) {
        killShellProcessTree(child.pid, "SIGKILL");
        fail(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      input.options.onHandover?.(job);
      succeed(HANDOVER_EXIT_CODE);
    }, syncWaitMs);

    if (input.signal) {
      if (input.signal.aborted) onAbort();
      else input.signal.addEventListener("abort", onAbort, { once: true });
    }

    const reportSandboxExit = (): void => {
      if (!resolvedSandbox) return;
      const report = sandboxExitReport({
        backend,
        stderr: stderrTail.text(),
        stderrLastLine: stderrTail.lastLine(BACKEND_FAILURE_REASON_CHARS),
        policy: resolvedSandbox,
        enforcement,
      });
      if (job) {
        job.recordSandboxReport(report);
        return;
      }
      input.options.onSandbox?.(report);
    };

    waitForShellExit(child, timers).then(
      (exitCode) => {
        reportSandboxExit();
        if (job) {
          job.markExited(exitCode);
          return;
        }
        succeed(exitCode);
      },
      (error: Error) => {
        reportSandboxExit();
        if (job) {
          job.markExited(null);
          return;
        }
        fail(error);
      },
    );
  });
}

function sandboxExitReport(input: {
  backend: string | null;
  stderr: string;
  stderrLastLine: string;
  policy: ResolvedSandboxPolicy;
  enforcement: SandboxEnforcement;
}): SandboxCallReport {
  const mode = input.policy.mode;
  const verdict = classifySandboxStderr(input.backend, input.stderr, input.policy);
  if (verdict === "denied") return sandboxDenialReport({ mode, enforcement: input.enforcement });
  if (verdict === "backend-failed") {
    return {
      mode,
      denied: false,
      enforcement: "none",
      failure: "backend-failed",
      note: sandboxBackendFailedMessage(input.backend ?? "sandbox", input.stderrLastLine),
    };
  }
  return { mode, denied: false, enforcement: input.enforcement, failure: null, note: null };
}

function createStderrTail(): { push(chunk: Buffer): void; text(): string; lastLine(max: number): string } {
  const chunks: Buffer[] = [];
  let size = 0;
  const text = (): string => Buffer.concat(chunks).toString("utf8");
  return {
    push(chunk) {
      chunks.push(chunk);
      size += chunk.length;
      while (size > STDERR_TAIL_BYTES && chunks.length > 1) size -= chunks.shift()!.length;
    },
    text,
    lastLine(max) {
      const lines = text()
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const last = lines.at(-1) ?? "";
      return last.length > max ? `${last.slice(0, max)}…` : last;
    },
  };
}

let commandSyncWaitSeconds = COMMAND_SYNC_WAIT_SECONDS;

export function setCommandSyncWaitSecondsForTests(seconds: number | null): void {
  commandSyncWaitSeconds = seconds ?? COMMAND_SYNC_WAIT_SECONDS;
}

function resolveSyncWaitMs(timeout: number | undefined): number {
  if (timeout === undefined) return commandSyncWaitSeconds * 1000;
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error("Invalid timeout: must be a finite number of seconds");
  }
  const timeoutMs = timeout * 1000;
  if (timeoutMs > MAX_SYNC_WAIT_MS) {
    throw new Error(`Invalid timeout: maximum is ${MAX_SYNC_WAIT_MS / 1000} seconds`);
  }
  return timeoutMs;
}

function waitForShellExit(child: ChildProcess, timers: BackgroundShellTimers): Promise<number | null> {
  return new Promise((resolve, reject) => {
    let exited = false;
    let settled = false;
    let exitCode: number | null = null;
    let stdoutEnded = !child.stdout;
    let stderrEnded = !child.stderr;
    let grace: unknown;

    const clearGrace = (): void => {
      if (grace === undefined) return;
      timers.clearTimeout(grace);
      grace = undefined;
    };
    const cleanup = (): void => {
      clearGrace();
      child.removeListener("error", onError);
      child.removeListener("exit", onExit);
      child.removeListener("close", onClose);
      child.stdout?.removeListener("end", onStdoutEnd);
      child.stderr?.removeListener("end", onStderrEnd);
      child.stdout?.removeListener("data", onData);
      child.stderr?.removeListener("data", onData);
    };
    const finalize = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(exitCode);
    };
    const armGrace = (): void => {
      clearGrace();
      grace = timers.setTimeout(finalize, EXIT_STDIO_GRACE_MS);
    };
    const maybeFinalize = (): void => {
      if (exited && stdoutEnded && stderrEnded) finalize();
    };
    const onData = (): void => {
      if (exited && !settled) armGrace();
    };
    const onStdoutEnd = (): void => {
      stdoutEnded = true;
      maybeFinalize();
    };
    const onStderrEnd = (): void => {
      stderrEnded = true;
      maybeFinalize();
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      exited = true;
      exitCode = code ?? (signal ? 128 + (osConstants.signals[signal] ?? 0) : 1);
      maybeFinalize();
      if (!settled) armGrace();
    };
    const onClose = (code: number | null): void => {
      if (code !== null) exitCode = code;
      finalize();
    };
    const onError = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    child.stdout?.once("end", onStdoutEnd);
    child.stderr?.once("end", onStderrEnd);
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("error", onError);
    child.once("exit", onExit);
    child.once("close", onClose);
  });
}

function killShellProcessTree(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return;
  if (process.platform === "win32") {
    killOnWindows(pid);
    return;
  }
  if (!signalProcess(-pid, signal)) signalProcess(pid, signal);
}

const defaultSignals: BackgroundShellSignals = {
  terminate: (pid) => killShellProcessTree(pid, "SIGTERM"),
  kill: (pid) => killShellProcessTree(pid, "SIGKILL"),
};

function killOnWindows(pid: number): void {
  const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
  try {
    const killer = nodeSpawn(taskkill, ["/F", "/T", "/PID", String(pid)], {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
    });
    killer.once("error", () => {});
  } catch {
    return;
  }
}

function signalProcess(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}
