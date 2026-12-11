import { afterEach, describe, expect, it } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import {
  AGENT_HOST_ACTIVITY_BACKGROUND_JOBS,
  AGENT_HOST_ACTIVITY_SUBAGENT_TASKS,
  createAgentHostActivityRegistry,
  getAgentHostActivityRegistry,
  registerDefaultAgentHostActivitySources,
} from "@/lib/server/agent-host/activity";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import type { SessionRuntimeBackgroundWork } from "@/lib/shared/session-runtime";
import { decodeAgentHostFrame, encodeAgentHostFrame } from "@/lib/shared/agent-host-protocol";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const SESSION = "session-1";

function registerJob(sessionId = SESSION): string {
  const job = getBackgroundShellJobs().registerJob({ sessionId, command: "sleep 60", cwd: "/tmp" });
  return job.id;
}

afterEach(() => {
  getBackgroundShellJobs().killSessionJobs(SESSION);
});

function hostWithWork(countWork: (sessionId: string) => SessionRuntimeBackgroundWork) {
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => {
      throw new Error("this host never opens sessions");
    },
    onStop: () => {},
    countWork,
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return { pair, host };
}

describe("agent host background work", () => {
  it("encodes and decodes a work status command", () => {
    const frame = {
      type: "command" as const,
      id: "work-1",
      command: { kind: "work_status" as const, sessionId: SESSION },
    };
    const decoded = decodeAgentHostFrame(encodeAgentHostFrame(frame));
    expect(decoded.ok).toBe(true);
    expect(decoded.ok && decoded.frame).toEqual(frame);
  });

  it("answers a work status query with the counts of the host process", async () => {
    const { pair, host } = hostWithWork((sessionId) => ({
      runningJobs: getBackgroundShellJobs().runningCount(sessionId),
      unfinishedSubagentTasks: 2,
    }));
    expect(host.sessionIds).toEqual([]);
    registerJob();

    const answer = new Promise<unknown>((resolve) => {
      pair.mother.onFrame((frame) => {
        if (frame.type === "response" && frame.id === "work-1") resolve(frame);
      });
    });
    pair.mother.send({ type: "command", id: "work-1", command: { kind: "work_status", sessionId: SESSION } });
    expect(await answer).toEqual({
      type: "response",
      id: "work-1",
      ok: true,
      result: { runningJobs: 1, unfinishedSubagentTasks: 2 },
    });
  });

  it("counts registered sources as activity so an idle host is not mistaken for a free one", () => {
    const registry = createAgentHostActivityRegistry();
    expect(registry.isActive()).toBe(false);
    registerDefaultAgentHostActivitySources(registry);
    expect(registry.snapshot()).toEqual({
      [AGENT_HOST_ACTIVITY_BACKGROUND_JOBS]: 0,
      [AGENT_HOST_ACTIVITY_SUBAGENT_TASKS]: 0,
    });

    const jobId = registerJob();
    expect(registry.snapshot()[AGENT_HOST_ACTIVITY_BACKGROUND_JOBS]).toBe(1);
    expect(registry.isActive()).toBe(true);

    getBackgroundShellJobs().get(SESSION, jobId)?.markExited(0);
    expect(registry.isActive()).toBe(false);
  });

  it("drops a source once its registration is released", () => {
    const registry = createAgentHostActivityRegistry();
    const off = registerDefaultAgentHostActivitySources(registry);
    off();
    expect(registry.snapshot()).toEqual({});
  });

  it("keeps background jobs running when the host stops", () => {
    const { host } = hostWithWork(() => ({ runningJobs: 0, unfinishedSubagentTasks: 0 }));
    registerJob();
    host.stop("shutdown");
    expect(getBackgroundShellJobs().runningCount(SESSION)).toBe(1);
  });

  it("measures the process-wide activity of the shared registry", () => {
    const registry = getAgentHostActivityRegistry();
    const off = registerDefaultAgentHostActivitySources(registry);
    try {
      registerJob();
      expect(registry.activeCount()).toBeGreaterThanOrEqual(1);
    } finally {
      off();
    }
  });
});
