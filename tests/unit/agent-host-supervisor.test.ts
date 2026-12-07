import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { NODE_RUNTIME_FLAGS, nodeCommandArgs } from "../../bin/node-args.js";
import {
  agentHostBundlePath,
  createAgentHostSupervisor,
  descendantPids,
  endProcessTree,
  resolveAgentHostLaunch,
  resolveAgentHostShutdownMs,
  type AgentHostSupervisor,
} from "@/lib/server/agent-host/supervisor";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { adoptHostedRuntime } from "@/lib/server/agent-host/recovery";
import { getRegistry } from "@/lib/server/session-registry";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import type { AgentHostLink } from "@/lib/server/agent-host/link";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const FIXTURE = path.join(repoRoot, "tests", "fixtures", "agent-host-fixture.mjs");

const supervisors: AgentHostSupervisor[] = [];

afterEach(() => {
  for (const supervisor of supervisors.splice(0)) supervisor.shutdown();
});

function supervisorWith(env: Record<string, string> = {}): AgentHostSupervisor {
  const supervisor = createAgentHostSupervisor({
    gracefulMs: 150,
    launch: () => ({
      ok: true,
      launch: {
        file: process.execPath,
        args: nodeCommandArgs([FIXTURE]),
        cwd: repoRoot,
        env: { ...process.env, ...env },
        fromSource: false,
      },
    }),
  });
  supervisors.push(supervisor);
  return supervisor;
}

function waitForFrame(
  link: AgentHostLink,
  match: (frame: AgentHostFrame) => boolean,
  timeoutMs = 10_000,
): Promise<AgentHostFrame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("timed out waiting for a host frame"));
    }, timeoutMs);
    const off = link.onFrame((frame) => {
      if (!match(frame)) return;
      clearTimeout(timer);
      off();
      resolve(frame);
    });
  });
}

function waitForClose(link: AgentHostLink, timeoutMs = 10_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for the host link to close")), timeoutMs);
    link.onClose(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function pingResultOf(frame: AgentHostFrame): { pid: number; execArgv: string[] } {
  if (frame.type !== "response" || !frame.ok) throw new Error("expected a successful response frame");
  return frame.result as { pid: number; execArgv: string[] };
}

function isPingResponse(frame: AgentHostFrame): boolean {
  return frame.type === "response" && frame.id.startsWith("ping-");
}

async function waitUntil(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for a condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("agent host launch", () => {
  function launchTree(): string {
    const root = mkdtempSync(path.join(tmpdir(), "agent-host-launch-"));
    mkdirSync(path.join(root, "lib", "server", "agent-host"), { recursive: true });
    writeFileSync(path.join(root, "lib", "server", "agent-host", "main.ts"), "export const x = 1;\n");
    mkdirSync(path.join(root, ".next", "agent-host"), { recursive: true });
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(path.join(root, "scripts", "ts-source-hooks.mjs"), "");
    return root;
  }

  it("builds the host command from the shared node flag list", () => {
    const root = launchTree();
    try {
      const bundlePath = agentHostBundlePath(root, ".next");
      writeFileSync(bundlePath, "export {};\n");
      const result = resolveAgentHostLaunch({ root, distDir: ".next" });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.launch.args).toEqual(nodeCommandArgs([bundlePath]));
      expect(result.launch.fromSource).toBe(false);
      for (const flag of NODE_RUNTIME_FLAGS) {
        expect(result.launch.args).toContain(flag);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("runs the source entry when the bundle has not been built", () => {
    const root = launchTree();
    try {
      const result = resolveAgentHostLaunch({ root, distDir: ".next" });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.launch.fromSource).toBe(true);
      expect(result.launch.args).toEqual(
        nodeCommandArgs([
          "--import",
          pathToFileURL(path.join(root, "scripts", "ts-source-hooks.mjs")).href,
          path.join(root, "lib", "server", "agent-host", "main.ts"),
        ]),
      );
      for (const flag of NODE_RUNTIME_FLAGS) {
        expect(result.launch.args).toContain(flag);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("runs the source entry when the bundle is older than the sources", () => {
    const root = launchTree();
    try {
      const bundlePath = agentHostBundlePath(root, ".next");
      writeFileSync(bundlePath, "export {};\n");
      const past = new Date(Date.now() - 60_000);
      utimesSync(bundlePath, past, past);

      const result = resolveAgentHostLaunch({ root, distDir: ".next" });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.launch.fromSource).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports a missing bundle instead of spawning something that is not there", () => {
    const result = resolveAgentHostLaunch({ root: repoRoot, distDir: "no-such-dist", exists: () => false });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain("agent-host");
  });
});

describe("agent host supervisor", () => {
  it("spawns a host with the shared node flags and reads its frames back", async () => {
    const supervisor = supervisorWith();
    const link = supervisor.link();
    link.send({ type: "command", id: "ping-1", command: { kind: "ping" } });
    const result = pingResultOf(await waitForFrame(link, isPingResponse));
    expect(result.execArgv).toEqual(expect.arrayContaining([...NODE_RUNTIME_FLAGS]));
    expect(result.pid).toBeGreaterThan(0);
    expect(supervisor.isRunning()).toBe(true);
  });

  it("keeps reading frames when something writes noise to the host stdout", async () => {
    const supervisor = supervisorWith({ FIXTURE_NOISE: "1" });
    const link = supervisor.link();
    link.send({ type: "command", id: "ping-2", command: { kind: "ping" } });
    await waitForFrame(link, isPingResponse);
    expect(link.droppedFrames).toBeGreaterThan(0);
  });

  it("cleans up and reports a lost link when the host exits on its own", async () => {
    const supervisor = supervisorWith({ FIXTURE_EXIT_AFTER_MS: "60" });
    const link = supervisor.link();
    const lost = new Promise<string>((resolve) => supervisor.onLost(resolve));
    await waitForClose(link);
    expect(await lost).toContain("exited");
    expect(supervisor.isRunning()).toBe(false);
    expect(supervisor.droppedHosts).toBe(1);
  });

  it("spawns a fresh host after the previous one is gone", async () => {
    const supervisor = supervisorWith({ FIXTURE_EXIT_AFTER_MS: "60" });
    const firstLink = supervisor.link();
    firstLink.send({ type: "command", id: "ping-3", command: { kind: "ping" } });
    const first = pingResultOf(await waitForFrame(firstLink, isPingResponse));
    await waitForClose(firstLink);

    const secondLink = supervisor.link();
    secondLink.send({ type: "command", id: "ping-4", command: { kind: "ping" } });
    const second = pingResultOf(await waitForFrame(secondLink, isPingResponse));
    expect(second.pid).not.toBe(first.pid);
    expect(supervisor.isRunning()).toBe(true);
  });

  it("kills the host process when the supervisor shuts down", async () => {
    const supervisor = supervisorWith();
    const link = supervisor.link();
    link.send({ type: "command", id: "ping-5", command: { kind: "ping" } });
    const result = pingResultOf(await waitForFrame(link, isPingResponse));
    supervisor.shutdown();
    await waitForClose(link);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(isAlive(result.pid)).toBe(false);
  });

  it("keeps a turn's event sequence intact while libraries log to stdout mid-turn", async () => {
    const supervisor = supervisorWith();
    const link = supervisor.link();
    const runtime = createAgentHostRuntime({
      link,
      request: { sessionId: "fixture-session", sessionFile: "/tmp/fixture-session.jsonl", cwd: repoRoot },
    });
    await runtime.ready();

    const events: SessionEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    await runtime.send({ type: "prompt", message: "hello" });
    await waitUntil(() => events.some((event) => event.type === "agent_settled"));

    expect(events.map((event) => event.type)).toEqual([
      "agent_start",
      "turn_start",
      "message_start",
      "message_end",
      "message_start",
      "message_update",
      "message_end",
      "agent_end",
      "agent_settled",
    ]);
    expect(runtime.isRunning()).toBe(false);
    expect(link.droppedFrames).toBe(0);
    expect(runtime.droppedEvents).toBe(0);
  });
});

describe("the host leaves no orphan behind", () => {
  it("exits when the mother side of the link closes", async () => {
    const supervisor = supervisorWith({ FIXTURE_STUBBORN: "0" });
    const link = supervisor.link();
    link.send({ type: "command", id: "ping-9", command: { kind: "ping" } });
    const { pid } = pingResultOf(await waitForFrame(link, isPingResponse));

    link.close();
    await waitForClose(link);
    await waitUntil(() => !isAlive(pid));
  });

  it("ends the host and its descendants when it outlives the grace window", async () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "pi-work-orphan-"));
    const pidFile = path.join(scratch, "grandchild.pid");
    const supervisor = supervisorWith({
      FIXTURE_STUBBORN: "1",
      FIXTURE_GRANDCHILD_PID_FILE: pidFile,
    });
    const link = supervisor.link();
    link.send({ type: "command", id: "ping-10", command: { kind: "ping" } });
    const { pid } = pingResultOf(await waitForFrame(link, isPingResponse));
    await waitUntil(() => existsSync(pidFile));
    const grandchildPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(isAlive(grandchildPid)).toBe(true);

    supervisor.shutdown();

    await waitUntil(() => !isAlive(pid));
    await waitUntil(() => !isAlive(grandchildPid));
    rmSync(scratch, { recursive: true, force: true });
  });

  it("does not count a host that said goodbye as a crash", async () => {
    const supervisor = supervisorWith({ FIXTURE_EXIT_AFTER_MS: "60", FIXTURE_GRACEFUL: "1" });
    const link = supervisor.link();
    const lost = new Promise<string>((resolve) => supervisor.onLost(resolve));
    await waitForClose(link);

    expect(await lost).toBe("agent host shut down");
    expect(supervisor.droppedHosts).toBe(0);
  });
});

describe("recovering from a lost host", () => {
  it("clears the registry and spawns a fresh host on the next open", async () => {
    const supervisor = supervisorWith({ FIXTURE_EXIT_AFTER_MS: "200" });
    const firstLink = supervisor.link();
    const runtime = createAgentHostRuntime({
      link: firstLink,
      request: { sessionId: "fixture-session", sessionFile: "/tmp/fixture-session.jsonl", cwd: repoRoot },
    });
    await runtime.ready();
    adoptHostedRuntime("fixture-session", runtime);
    expect(getRegistry().get("fixture-session")).toBe(runtime);

    let lostNotifications = 0;
    runtime.onDestroy(() => {
      lostNotifications += 1;
    });

    await waitUntil(() => !runtime.isAlive());
    expect(lostNotifications).toBe(1);
    expect(getRegistry().has("fixture-session")).toBe(false);
    await expect(runtime.send({ type: "prompt", message: "late" })).rejects.toThrow();

    const secondLink = supervisor.link();
    const reopened = createAgentHostRuntime({
      link: secondLink,
      request: { sessionId: "fixture-session", sessionFile: "/tmp/fixture-session.jsonl", cwd: repoRoot },
    });
    adoptHostedRuntime("fixture-session", reopened);
    const snapshot = await reopened.ready();

    expect(snapshot.isAlive).toBe(true);
    expect(getRegistry().get("fixture-session")).toBe(reopened);
    reopened.destroy();
    expect(getRegistry().has("fixture-session")).toBe(false);
  });
});

describe("ending a process tree", () => {
  const table = [
    { pid: 1, ppid: 0 },
    { pid: 10, ppid: 1 },
    { pid: 11, ppid: 10 },
    { pid: 12, ppid: 10 },
    { pid: 13, ppid: 12 },
    { pid: 99, ppid: 1 },
  ];

  it("walks down every known descendant and nobody else", () => {
    expect(descendantPids(10, table).sort((a, b) => a - b)).toEqual([11, 12, 13]);
  });

  it("kills children before the parent and then the host itself", () => {
    const killed: number[] = [];
    const result = endProcessTree({
      pid: 10,
      listProcesses: () => table,
      sendSignal: (pid) => {
        killed.push(pid);
      },
    });
    expect(killed).toEqual([13, 12, 11, 10]);
    expect(result).toEqual([13, 12, 11, 10]);
  });

  it("still kills the host when the process table is unreadable", () => {
    const killed: number[] = [];
    endProcessTree({
      pid: 10,
      listProcesses: () => {
        throw new Error("no ps");
      },
      sendSignal: (pid) => {
        killed.push(pid);
      },
    });
    expect(killed).toEqual([10]);
  });

  it("defaults the grace window and refuses nonsense", () => {
    expect(resolveAgentHostShutdownMs({})).toBe(3000);
    expect(resolveAgentHostShutdownMs({ PI_WORK_AGENT_SHUTDOWN_MS: "500" })).toBe(500);
    for (const value of ["nope", "0", "-1", "  "]) {
      expect(resolveAgentHostShutdownMs({ PI_WORK_AGENT_SHUTDOWN_MS: value })).toBe(3000);
    }
  });
});

describe("the mother's own exit", () => {
  const SUPERVISOR_SOURCE = path.join(repoRoot, "lib", "server", "agent-host", "supervisor.ts");

  it("stops the host on SIGINT and SIGTERM and re-raises the signal afterwards", () => {
    const source = readFileSync(SUPERVISOR_SOURCE, "utf8");

    expect(source).toMatch(/for \(const signal of \["SIGINT", "SIGTERM"\] as const\)/);
    expect(source).toMatch(/process\.kill\(process\.pid, signal\)/);
  });

  it("lets the host exit by itself before the tree is ended", () => {
    const source = readFileSync(SUPERVISOR_SOURCE, "utf8");

    expect(source).toMatch(/entry\.link\.close\(\)/);
    expect(source).toMatch(/endTree\(pid\)/);
  });
});
