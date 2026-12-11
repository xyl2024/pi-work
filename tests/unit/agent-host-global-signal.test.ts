import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  createAgentHostSupervisor,
  type AgentHostChildProcess,
  type AgentHostSupervisor,
} from "@/lib/server/agent-host/supervisor";
import { createStatusBroadcaster } from "@/lib/server/status-stream/broadcaster";
import { createStatusSources } from "@/lib/server/status-stream/sources";
import { recordCall } from "@/lib/server/token-audit-store";
import { encodeAgentHostFrame, type AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import type { StatusFrame } from "@/lib/shared/status-stream";

const roots: string[] = [];
const supervisors: AgentHostSupervisor[] = [];

const originalTokenDb = process.env.PI_WORK_TOKEN_AUDIT_DB;
const originalSchedulerDb = process.env.PI_WORK_SCHEDULER_DB;

function resetDbGlobals(): void {
  const globals = globalThis as {
    __piTokenAuditDb?: { close: () => void };
    __piSchedulerDb?: { close: () => void };
    __piSchedulerMigrated?: boolean;
  };
  globals.__piTokenAuditDb?.close();
  delete globals.__piTokenAuditDb;
  globals.__piSchedulerDb?.close();
  delete globals.__piSchedulerDb;
  delete globals.__piSchedulerMigrated;
}

function useTemporaryDatabases(): void {
  resetDbGlobals();
  const root = mkdtempSync(join(tmpdir(), "agent-host-global-signal-"));
  roots.push(root);
  process.env.PI_WORK_TOKEN_AUDIT_DB = join(root, "token-audit.db");
  process.env.PI_WORK_SCHEDULER_DB = join(root, "scheduler.db");
}

afterEach(() => {
  for (const supervisor of supervisors.splice(0)) supervisor.shutdown();
  resetDbGlobals();
  if (originalTokenDb === undefined) delete process.env.PI_WORK_TOKEN_AUDIT_DB;
  else process.env.PI_WORK_TOKEN_AUDIT_DB = originalTokenDb;
  if (originalSchedulerDb === undefined) delete process.env.PI_WORK_SCHEDULER_DB;
  else process.env.PI_WORK_SCHEDULER_DB = originalSchedulerDb;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface FakeHost {
  child: AgentHostChildProcess;
  host: PassThrough;
}

function fakeHost(): FakeHost {
  const host = new PassThrough();
  return {
    host,
    child: {
      stdin: new PassThrough(),
      stdout: host,
      stderr: null,
      kill: () => true,
      once: () => {},
    },
  };
}

function startSupervisor(child: AgentHostChildProcess): AgentHostSupervisor {
  const supervisor = createAgentHostSupervisor({
    launch: () => ({
      ok: true,
      launch: {
        file: process.execPath,
        args: [],
        cwd: process.cwd(),
        env: process.env,
        fromSource: false,
      },
    }),
    spawnHost: () => child,
    gracefulMs: 10,
  });
  supervisors.push(supervisor);
  supervisor.link();
  return supervisor;
}

function sendToMother(host: PassThrough, frame: AgentHostFrame): void {
  host.write(`${encodeAgentHostFrame(frame)}\n`);
}

async function nextFrame(frames: StatusFrame[], from: number): Promise<StatusFrame> {
  const deadline = Date.now() + 5000;
  while (frames.length <= from && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const frame = frames[from];
  if (!frame) throw new Error("the global topic never pushed a frame");
  return frame;
}

describe("the host link carries global frames", () => {
  it("pushes a fresh today total to the global topic when the host reports a token call", async () => {
    useTemporaryDatabases();
    const { child, host } = fakeHost();
    startSupervisor(child);

    const broadcaster = createStatusBroadcaster(createStatusSources());
    const frames: StatusFrame[] = [];
    const unsubscribe = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    try {
      const first = await nextFrame(frames, 0);
      if (first.type !== "global") throw new Error("expected a global frame");

      recordCall({
        ts: Date.now(),
        sessionId: "session-1",
        messageId: "message-1",
        source: "user",
        provider: "test-provider",
        modelId: "test-model",
        api: "test-api",
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 300,
        cacheWriteTokens: 20,
        costInput: 0.1,
        costOutput: 0.2,
        costRead: 0.3,
        costWrite: 0.4,
        costTotal: 1,
        durationMs: 10,
        error: null,
      });

      expect(first.status.today).toEqual({ tokens: 0, cost: 0 });

      sendToMother(host, { type: "global_status", signal: "token_audit", at: Date.now() });

      const pushed = await nextFrame(frames, 1);
      if (pushed.type !== "global") throw new Error("expected a global frame");
      expect(pushed.status.today).toEqual({ tokens: 470, cost: 1 });
      expect(pushed.revision).toBeGreaterThan(first.revision);
    } finally {
      unsubscribe();
    }
  });

  it("keeps the snapshot aligned without replaying the frame that arrived before subscribing", async () => {
    useTemporaryDatabases();
    const { child, host } = fakeHost();
    startSupervisor(child);

    recordCall({
      ts: Date.now(),
      sessionId: "session-2",
      messageId: "message-2",
      source: "user",
      provider: "test-provider",
      modelId: "test-model",
      api: "test-api",
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costInput: 0.5,
      costOutput: 0,
      costRead: 0,
      costWrite: 0,
      costTotal: 0.5,
      durationMs: 1,
      error: null,
    });
    sendToMother(host, { type: "global_status", signal: "token_audit", at: Date.now() });

    const broadcaster = createStatusBroadcaster(createStatusSources());
    const frames: StatusFrame[] = [];
    const unsubscribe = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    try {
      const first = await nextFrame(frames, 0);
      if (first.type !== "global") throw new Error("expected a global frame");
      expect(first.status.today).toEqual({ tokens: 2, cost: 0.5 });
    } finally {
      unsubscribe();
    }
  });
});
