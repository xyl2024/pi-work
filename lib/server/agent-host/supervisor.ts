import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { nodeCommandArgs } from "../../../bin/node-args.js";
import { createLogger } from "../logger";
import { clearBackgroundJobs } from "../background-jobs-status";
import { applyGlobalStatusFrame } from "./global-signal";
import { createAgentHostLink, type AgentHostDuplex, type AgentHostLink } from "./link";
import { installMotherActionHandlers } from "./mother-actions";

const log = createLogger("agent-host-supervisor");

const HOST_BUNDLE_DIR = "agent-host";
const HOST_BUNDLE_NAME = "host.mjs";
const HOST_SOURCE_ENTRY = path.join("lib", "server", "agent-host", "main.ts");
const SOURCE_HOOKS = path.join("scripts", "ts-source-hooks.mjs");

export interface AgentHostLaunch {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  fromSource: boolean;
}

export type AgentHostLaunchResult = { ok: true; launch: AgentHostLaunch } | { ok: false; reason: string };

export interface AgentHostChildProcess {
  pid?: number;
  stdin: NodeJS.WritableStream | null;
  stdout: NodeJS.ReadableStream | null;
  stderr: NodeJS.ReadableStream | null;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: "exit", listener: () => void): unknown;
}

export interface AgentHostSupervisorDeps {
  launch?: () => AgentHostLaunchResult;
  spawnHost?: (launch: AgentHostLaunch) => AgentHostChildProcess;
  listProcesses?: () => ProcessTreeEntry[];
  sendSignal?: (pid: number, signal: NodeJS.Signals) => void;
  gracefulMs?: number;
  timers?: AgentHostSupervisorTimers;
}

export interface ProcessTreeEntry {
  pid: number;
  ppid: number;
}

export interface AgentHostSupervisorTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface AgentHostSupervisor {
  link(): AgentHostLink;
  isRunning(): boolean;
  readonly droppedHosts: number;
  onLost(listener: (reason: string) => void): () => void;
  shutdown(): void;
}

export const DEFAULT_AGENT_HOST_SHUTDOWN_MS = 3000;

export function resolveAgentHostShutdownMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.PI_WORK_AGENT_SHUTDOWN_MS?.trim();
  if (!raw) return DEFAULT_AGENT_HOST_SHUTDOWN_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_AGENT_HOST_SHUTDOWN_MS;
}

export function descendantPids(pid: number, processes: ProcessTreeEntry[]): number[] {
  const children = new Map<number, number[]>();
  for (const entry of processes) {
    const siblings = children.get(entry.ppid);
    if (siblings) siblings.push(entry.pid);
    else children.set(entry.ppid, [entry.pid]);
  }
  const found: number[] = [];
  const queue = [...(children.get(pid) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift() as number;
    if (next === pid || found.includes(next)) continue;
    found.push(next);
    queue.push(...(children.get(next) ?? []));
  }
  return found;
}

export function endProcessTree(options: {
  pid: number;
  listProcesses: () => ProcessTreeEntry[];
  sendSignal: (pid: number, signal: NodeJS.Signals) => void;
}): number[] {
  let processes: ProcessTreeEntry[] = [];
  try {
    processes = options.listProcesses();
  } catch {
    processes = [];
  }
  const tree = [...descendantPids(options.pid, processes)].reverse();
  for (const childPid of tree) {
    try {
      options.sendSignal(childPid, "SIGKILL");
    } catch {}
  }
  try {
    options.sendSignal(options.pid, "SIGKILL");
  } catch {}
  return [...tree, options.pid];
}

export function agentHostBundlePath(root: string, distDir: string): string {
  return path.join(root, distDir, HOST_BUNDLE_DIR, HOST_BUNDLE_NAME);
}

function newestMtime(dir: string, until: string): number {
  let newest = 0;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (full === until) continue;
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      newest = Math.max(newest, newestMtime(full, until));
    } else {
      newest = Math.max(newest, stats.mtimeMs);
    }
  }
  return newest;
}

export function agentHostBundleIsStale(options: {
  root: string;
  bundlePath: string;
  exists?: (target: string) => boolean;
}): boolean {
  const exists = options.exists ?? existsSync;
  if (!exists(options.bundlePath)) return true;
  const sourceRoot = path.join(options.root, "lib");
  if (!exists(sourceRoot)) return false;
  let bundleMtime = 0;
  try {
    bundleMtime = statSync(options.bundlePath).mtimeMs;
  } catch {
    return true;
  }
  return newestMtime(sourceRoot, options.bundlePath) > bundleMtime;
}

export function resolveAgentHostLaunch(options: {
  root: string;
  distDir: string;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (target: string) => boolean;
}): AgentHostLaunchResult {
  const bundlePath = agentHostBundlePath(options.root, options.distDir);
  const exists = options.exists ?? existsSync;
  const file = options.execPath ?? process.execPath;
  const cwd = options.root;
  const env = { ...(options.env ?? process.env) };
  if (exists(bundlePath) && !agentHostBundleIsStale({ root: options.root, bundlePath, exists })) {
    return { ok: true, launch: { file, args: nodeCommandArgs([bundlePath]), cwd, env, fromSource: false } };
  }
  const sourceEntry = path.join(cwd, HOST_SOURCE_ENTRY);
  const hooks = path.join(cwd, SOURCE_HOOKS);
  if (exists(sourceEntry) && exists(hooks)) {
    log.info("running the agent host from source", { sourceEntry, bundlePath });
    return {
      ok: true,
      launch: {
        file,
        args: nodeCommandArgs(["--import", pathToFileURL(hooks).href, sourceEntry]),
        cwd,
        env,
        fromSource: true,
      },
    };
  }
  return {
    ok: false,
    reason: `agent host bundle is missing and this checkout has no source entry to run: ${bundlePath}`,
  };
}

function childDuplex(child: AgentHostChildProcess): AgentHostDuplex {
  return {
    write(chunk) {
      child.stdin?.write(chunk);
    },
    onData(listener) {
      const handler = (chunk: Buffer): void => listener(chunk);
      child.stdout?.on("data", handler);
      return () => {
        child.stdout?.off("data", handler);
      };
    },
    onClose(listener) {
      const handler = (): void => listener();
      child.stdout?.once("end", handler);
      child.once("exit", handler);
      return () => {
        child.stdout?.off("end", handler);
      };
    },
    close() {
      child.stdin?.end();
    },
  };
}

function defaultRoot(): string {
  return (process.env.PI_WORK_APP_ROOT ?? "").trim() || process.cwd();
}

function readProcessTable(): ProcessTreeEntry[] {
  const output = execFileSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" });
  const entries: ProcessTreeEntry[] = [];
  for (const line of output.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (Number.isFinite(pid) && Number.isFinite(ppid)) entries.push({ pid, ppid });
  }
  return entries;
}

function defaultEndProcessTree(pid: number): number[] {
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
    return [pid];
  }
  return endProcessTree({
    pid,
    listProcesses: readProcessTable,
    sendSignal: (target, signal) => process.kill(target, signal),
  });
}

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function defaultSpawn(launch: AgentHostLaunch): AgentHostChildProcess {
  const child = spawn(launch.file, launch.args, {
    cwd: launch.cwd,
    env: launch.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
  });
  return child as unknown as AgentHostChildProcess;
}

export function createAgentHostSupervisor(deps: AgentHostSupervisorDeps = {}): AgentHostSupervisor {
  const launch =
    deps.launch ??
    (() =>
      resolveAgentHostLaunch({
        root: defaultRoot(),
        distDir: (process.env.NEXT_DIST_DIR ?? "").trim() || ".next",
      }));
  const spawnHost = deps.spawnHost ?? defaultSpawn;
  const listProcesses = deps.listProcesses ?? readProcessTable;
  const sendSignal = deps.sendSignal ?? ((pid: number, signal: NodeJS.Signals) => process.kill(pid, signal));
  const endTree =
    deps.listProcesses || deps.sendSignal
      ? (pid: number): number[] => endProcessTree({ pid, listProcesses, sendSignal })
      : defaultEndProcessTree;
  const gracefulMs = deps.gracefulMs ?? resolveAgentHostShutdownMs();
  const timers = deps.timers ?? {
    set: (callback, ms) => setTimeout(callback, ms),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const lostListeners = new Set<(reason: string) => void>();
  let current: { child: AgentHostChildProcess; link: AgentHostLink; graceful: boolean } | null = null;
  let droppedHosts = 0;

  const broadcastLost = (reason: string): void => {
    for (const listener of [...lostListeners]) {
      try {
        listener(reason);
      } catch (error) {
        log.warn("agent host lost listener failed", { error: String(error) });
      }
    }
  };

  const start = (): AgentHostLink => {
    const resolved = launch();
    if (!resolved.ok) throw new Error(resolved.reason);
    const child = spawnHost(resolved.launch);
    const link = createAgentHostLink(childDuplex(child));
    installMotherActionHandlers(link);
    const entry = { child, link, graceful: false };
    current = entry;
    log.info("agent host spawned", { pid: child.pid, file: resolved.launch.file });
    const stopListening = link.onFrame((frame) => {
      switch (frame.type) {
        case "host_status":
          if (frame.status === "shutdown") entry.graceful = true;
          return;
        case "global_status":
          applyGlobalStatusFrame(frame);
          return;
        case "command":
        case "response":
        case "event":
          return;
        default: {
          const exhaustive: never = frame;
          return exhaustive;
        }
      }
    });
    const handleGone = (): void => {
      if (current !== entry) return;
      current = null;
      stopListening();
      link.close();
      clearBackgroundJobs();
      if (entry.graceful) {
        log.info("agent host shut down", { pid: child.pid });
        broadcastLost("agent host shut down");
        return;
      }
      droppedHosts += 1;
      log.warn("agent host is gone", { pid: child.pid });
      broadcastLost("agent host process exited");
    };
    child.once("exit", handleGone);
    link.onClose(handleGone);
    return link;
  };

  return {
    link() {
      if (current && current.link.isOpen) return current.link;
      return start();
    },
    isRunning() {
      return current !== null && current.link.isOpen;
    },
    get droppedHosts() {
      return droppedHosts;
    },
    onLost(listener) {
      lostListeners.add(listener);
      return () => {
        lostListeners.delete(listener);
      };
    },
    shutdown() {
      const entry = current;
      if (!entry) return;
      current = null;
      entry.link.close();
      const pid = entry.child.pid;
      if (typeof pid !== "number") return;
      const forceKill = timers.set(() => {
        if (!pidIsAlive(pid)) return;
        log.warn("agent host outlived the grace window, ending its process tree", { pid, gracefulMs });
        endTree(pid);
      }, gracefulMs);
      entry.child.once("exit", () => timers.clear(forceKill));
    },
  };
}

declare global {
  var __piAgentHostSupervisor: AgentHostSupervisor | undefined;
}

export function getAgentHostSupervisor(): AgentHostSupervisor {
  if (!globalThis.__piAgentHostSupervisor) {
    const supervisor = createAgentHostSupervisor();
    globalThis.__piAgentHostSupervisor = supervisor;
    const stop = (): void => supervisor.shutdown();
    process.once("exit", stop);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const handler = (): void => {
        stop();
        process.removeListener(signal, handler);
        setTimeout(() => {
          if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
        }, resolveAgentHostShutdownMs() + 50);
      };
      process.once(signal, handler);
    }
  }
  return globalThis.__piAgentHostSupervisor;
}
