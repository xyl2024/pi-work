import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { nodeCommandArgs } from "../../../bin/node-args.js";
import { createLogger } from "../logger";
import { createAgentHostLink, type AgentHostDuplex, type AgentHostLink } from "./link";
import { installMotherActionHandlers } from "./mother-actions";

const log = createLogger("agent-host-supervisor");

const HOST_BUNDLE_DIR = "agent-host";
const HOST_BUNDLE_NAME = "host.mjs";
const BUILD_SCRIPT = path.join("scripts", "build-agent-host.mjs");

export interface AgentHostLaunch {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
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
}

export interface AgentHostSupervisor {
  link(): AgentHostLink;
  isRunning(): boolean;
  readonly droppedHosts: number;
  onLost(listener: (reason: string) => void): () => void;
  shutdown(): void;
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
  build?: () => void;
}): AgentHostLaunchResult {
  const bundlePath = agentHostBundlePath(options.root, options.distDir);
  const exists = options.exists ?? existsSync;
  if (agentHostBundleIsStale({ root: options.root, bundlePath, exists })) {
    const buildScript = path.join(options.root, BUILD_SCRIPT);
    if (exists(buildScript)) {
      try {
        (options.build ?? runBuildScript)(options.root);
      } catch (error) {
        log.warn("agent host bundle build failed", { error: String(error) });
      }
    }
  }
  if (!exists(bundlePath)) {
    return {
      ok: false,
      reason: `agent host bundle is missing: ${bundlePath}`,
    };
  }
  return {
    ok: true,
    launch: {
      file: options.execPath ?? process.execPath,
      args: nodeCommandArgs([bundlePath]),
      cwd: options.root,
      env: { ...(options.env ?? process.env) },
    },
  };
}

function runBuildScript(root: string): void {
  execFileSync(process.execPath, [path.join(root, BUILD_SCRIPT)], {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
  });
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
  const launch = deps.launch ?? (() => resolveAgentHostLaunch({
    root: defaultRoot(),
    distDir: (process.env.NEXT_DIST_DIR ?? "").trim() || ".next",
  }));
  const spawnHost = deps.spawnHost ?? defaultSpawn;
  const lostListeners = new Set<(reason: string) => void>();
  let current: { child: AgentHostChildProcess; link: AgentHostLink } | null = null;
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
    const entry = { child, link };
    current = entry;
    log.info("agent host spawned", { pid: child.pid, file: resolved.launch.file });
    const handleGone = (): void => {
      if (current !== entry) return;
      current = null;
      droppedHosts += 1;
      link.close();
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
      entry.child.kill("SIGTERM");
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
    process.once("exit", () => supervisor.shutdown());
  }
  return globalThis.__piAgentHostSupervisor;
}
