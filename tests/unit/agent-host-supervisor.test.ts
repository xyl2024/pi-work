import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { NODE_RUNTIME_FLAGS, nodeCommandArgs } from "../../bin/node-args.js";
import {
  agentHostBundlePath,
  createAgentHostSupervisor,
  resolveAgentHostLaunch,
  type AgentHostSupervisor,
} from "@/lib/server/agent-host/supervisor";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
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
    launch: () => ({
      ok: true,
      launch: {
        file: process.execPath,
        args: nodeCommandArgs([FIXTURE]),
        cwd: repoRoot,
        env: { ...process.env, ...env },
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
  it("builds the host command from the shared node flag list", () => {
    const result = resolveAgentHostLaunch({
      root: path.join(repoRoot, "does-not-exist"),
      distDir: ".next",
      exists: (target) => target.endsWith("host.mjs"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.launch.args).toEqual(nodeCommandArgs([agentHostBundlePath(path.join(repoRoot, "does-not-exist"), ".next")]));
    for (const flag of NODE_RUNTIME_FLAGS) {
      expect(result.launch.args).toContain(flag);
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
