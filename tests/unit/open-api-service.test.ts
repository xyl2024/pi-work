import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: rpcMocks.startSessionRuntime,
}));

vi.mock("@/lib/server/session-registry", () => ({
  getRpcSession: rpcMocks.getRpcSession,
}));

import {
  handleOpenApiAbort,
  handleOpenApiPrompt,
  handleOpenApiStatus,
  type OpenApiLastAssistantMessage,
  type OpenApiSession,
  type OpenApiSessionPort,
  type OpenApiStatusSnapshot,
} from "@/lib/server/open-api/open-api-service";
import { enableOpenApiEntry, saveOpenApiExecutionConfig } from "@/lib/server/open-api/credentials";
import {
  rpcOpenApiPort,
  terminateOpenApiSession,
} from "@/lib/server/open-api/open-api-service";
import { dataPath } from "@/lib/server/data-dir";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-service-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function tokenFor(cwd: string): string {
  return enableOpenApiEntry(cwd).token;
}

class FakeSession implements OpenApiSession {
  actions: string[] = [];
  prompts: string[] = [];
  lastAssistantMessage: OpenApiLastAssistantMessage | null = null;
  contextUsage: OpenApiStatusSnapshot["contextUsage"] = null;
  private running = false;
  private compacting = false;
  private permissionGate = false;
  private turnEndWaiters: (() => void)[] = [];

  status(): OpenApiStatusSnapshot {
    const phase = !this.running
      ? null
      : this.permissionGate
        ? "permission_gate"
        : this.compacting
          ? "compacting"
          : "streaming";
    return {
      isRunning: this.running,
      phase,
      lastAssistantMessage: this.lastAssistantMessage,
      contextUsage: this.contextUsage,
    };
  }

  async dispatchPrompt(text: string): Promise<void> {
    this.actions.push("prompt");
    this.prompts.push(text);
  }

  async steer(text: string): Promise<void> {
    this.actions.push("steer");
    this.prompts.push(text);
  }

  async followUp(text: string): Promise<void> {
    this.actions.push("follow_up");
    this.prompts.push(text);
  }

  async abort(): Promise<void> {
    this.actions.push("abort");
    this.endTurn();
  }

  waitTurnEnd(timeoutMs: number): Promise<boolean> {
    if (!this.running) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.turnEndWaiters = this.turnEndWaiters.filter((w) => w !== settle);
        resolve(false);
      }, timeoutMs);
      const settle = () => {
        clearTimeout(timer);
        resolve(true);
      };
      this.turnEndWaiters.push(settle);
    });
  }

  startTurn(kind: "streaming" | "compacting" | "permission_gate" = "streaming"): void {
    this.running = true;
    this.compacting = kind === "compacting";
    this.permissionGate = kind === "permission_gate";
  }

  endTurn(): void {
    this.running = false;
    this.compacting = false;
    this.permissionGate = false;
    const waiters = this.turnEndWaiters;
    this.turnEndWaiters = [];
    for (const waiter of waiters) waiter();
  }
}

class FailingDispatchSession extends FakeSession {
  async dispatchPrompt(): Promise<void> {
    throw new Error("send failed");
  }
}

class FakePort implements OpenApiSessionPort {
  ensuredCwds: string[] = [];
  private readonly byCwd = new Map<string, FakeSession>();

  ensureSession(cwd: string): Promise<FakeSession> {
    this.ensuredCwds.push(cwd);
    let session = this.byCwd.get(cwd);
    if (!session) {
      session = new FakeSession();
      this.byCwd.set(cwd, session);
    }
    return Promise.resolve(session);
  }

  findSession(cwd: string): Promise<OpenApiSession | null> {
    return Promise.resolve(this.byCwd.get(cwd) ?? null);
  }

  sessionOf(cwd: string): FakeSession {
    const session = this.byCwd.get(cwd);
    if (!session) throw new Error(`no fake session for ${cwd}`);
    return session;
  }

  putSession(cwd: string, session: FakeSession): void {
    this.byCwd.set(cwd, session);
  }
}

function bearerRequest(
  method: "GET" | "POST",
  path: string,
  token: string | null,
  body?: unknown,
): Request {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`http://localhost:30143${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function prompt(
  port: OpenApiSessionPort,
  body: unknown,
  token: string | null,
  options?: { queueTimeoutMs: number },
): Promise<Response> {
  return await handleOpenApiPrompt(bearerRequest("POST", "/api/open/prompt", token, body), port, options);
}

describe("open api authentication", () => {
  it("rejects prompt requests without a bearer token", async () => {
    const port = new FakePort();
    const res = await prompt(port, { prompt: "hi" }, null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(port.ensuredCwds).toEqual([]);
  });

  it("rejects prompt requests with an unknown bearer token", async () => {
    const port = new FakePort();
    const res = await prompt(port, { prompt: "hi" }, "not-a-token");
    expect(res.status).toBe(401);
  });

  it("rejects status requests without a bearer token", async () => {
    const res = await handleOpenApiStatus(bearerRequest("GET", "/api/open/status", null), new FakePort());
    expect(res.status).toBe(401);
  });

  it("rejects abort requests with an unknown bearer token", async () => {
    const res = await handleOpenApiAbort(bearerRequest("POST", "/api/open/abort", "nope"), new FakePort());
    expect(res.status).toBe(401);
  });
});

describe("open api prompt validation", () => {
  it("rejects a body without a prompt", async () => {
    const token = tokenFor("/work");
    const res = await prompt(new FakePort(), {}, token);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request" });
  });

  it("rejects a non-string prompt", async () => {
    const token = tokenFor("/work");
    const res = await prompt(new FakePort(), { prompt: 42 }, token);
    expect(res.status).toBe(400);
  });

  it("rejects an unknown mode", async () => {
    const token = tokenFor("/work");
    const res = await prompt(new FakePort(), { prompt: "hi", mode: "yolo" }, token);
    expect(res.status).toBe(400);
  });
});

describe("open api prompt on an idle session", () => {
  it("dispatches the prompt and returns 202 immediately", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    const res = await prompt(port, { prompt: "hello" }, token);
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "prompt" });
    expect(port.sessionOf("/work").prompts).toEqual(["hello"]);
  });

  it("answers a failed dispatch with an explicit error instead of a fake 202", async () => {
    const port = new FakePort();
    port.putSession("/work", new FailingDispatchSession());
    const token = tokenFor("/work");
    const res = await prompt(port, { prompt: "hello" }, token);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "dispatch_failed" });
  });

  it("resolves the cwd from the token and reuses one session per cwd", async () => {
    const port = new FakePort();
    const workToken = tokenFor("/work");
    const otherToken = tokenFor("/other");

    await prompt(port, { prompt: "one" }, workToken);
    await prompt(port, { prompt: "two" }, workToken);
    await prompt(port, { prompt: "elsewhere" }, otherToken);

    expect(port.ensuredCwds).toEqual(["/work", "/work", "/other"]);
    expect(port.sessionOf("/work").prompts).toEqual(["one", "two"]);
    expect(port.sessionOf("/other").prompts).toEqual(["elsewhere"]);
  });
});

describe("open api prompt while streaming", () => {
  it("injects a steer by default", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "first" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const res = await prompt(port, { prompt: "nudge" }, token);

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "steer" });
    expect(session.actions).toContain("steer");
    expect(session.prompts).toContain("nudge");
  });

  it("queues as follow_up when mode is follow_up, answering 202 once dispatched", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "first" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const pending = prompt(port, { prompt: "next", mode: "follow_up" }, token);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(session.actions).not.toContain("follow_up");

    session.endTurn();
    const res = await pending;

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "follow_up" });
    expect(session.prompts).toContain("next");
  });

  it("keeps later requests queued instead of merging them", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "first" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const first = prompt(port, { prompt: "a", mode: "follow_up" }, token);
    const second = prompt(port, { prompt: "b", mode: "follow_up" }, token);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(session.actions.filter((a) => a === "follow_up")).toHaveLength(0);

    session.endTurn();
    const resA = await first;
    expect(await resA.json()).toEqual({ dispatched: "follow_up" });
    expect(session.prompts).toContain("a");

    session.endTurn();
    const resB = await second;
    expect(await resB.json()).toEqual({ dispatched: "follow_up" });
    expect(session.prompts).toContain("b");
  });
});

describe("open api prompt during compaction or permission gate", () => {
  it.each(["compacting", "permission_gate"] as const)(
    "queues the prompt as follow_up regardless of mode while %s",
    async (kind) => {
      const port = new FakePort();
      const token = tokenFor("/work");
      await prompt(port, { prompt: "first" }, token);
      const session = port.sessionOf("/work");
      session.startTurn(kind);

      const pendingSteer = prompt(port, { prompt: "steer-me", mode: "steer" }, token);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(session.actions).not.toContain("steer");

      session.endTurn();
      const res = await pendingSteer;

      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ dispatched: "follow_up" });
      expect(session.prompts).toContain("steer-me");
    },
  );
});

describe("open api queue timeout", () => {
  it("answers a queued request with an explicit error after the deadline", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "first" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const pending = prompt(port, { prompt: "late", mode: "follow_up" }, token, { queueTimeoutMs: 100 });
    const res = await pending;

    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: "queue_timeout" });
    expect(session.prompts).not.toContain("late");
  });

  it("leaves the session and already queued tasks unaffected by a timeout", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "first" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const doomed = prompt(port, { prompt: "doomed", mode: "follow_up" }, token, { queueTimeoutMs: 30 });
    await doomed;

    const survivor = prompt(port, { prompt: "survivor", mode: "follow_up" }, token, { queueTimeoutMs: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    session.endTurn();

    const res = await survivor;
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ dispatched: "follow_up" });
    expect(session.prompts).toContain("survivor");
    expect(session.prompts).not.toContain("doomed");
  });
});

describe("open api session lifecycle", () => {
  function fakeWrapper(overrides: { isAlive?: boolean } = {}) {
    return {
      isAlive: () => overrides.isAlive ?? false,
      isRunning: () => false,
      isCompacting: () => false,
      lastAssistantMessage: () => null,
      snapshotPendingGates: () => [],
      getContextUsage: () => undefined,
      sessionFile: "",
      send: vi.fn().mockResolvedValue(null),
      destroy: vi.fn(),
    };
  }

  function sessionMapping(): Record<string, { sessionId: string; sessionFile: string }> {
    const file = dataPath("open-api-sessions.json");
    if (!existsSync(file)) return {};
    return JSON.parse(readFileSync(file, "utf8"));
  }

  it("passes the saved four-field config to the session runtime start", async () => {
    saveOpenApiExecutionConfig("/work", {
      model: { provider: "openai", modelId: "gpt-5" },
      toolNames: ["read", "edit"],
      sandboxPolicy: { mode: "read-only", approval: "ask" },
      thinkingLevel: "high",
    });
    const wrapper = fakeWrapper();
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });

    const res = await prompt(rpcOpenApiPort, { prompt: "hi" }, tokenFor("/work"));

    expect(res.status).toBe(202);
    expect(rpcMocks.startSessionRuntime).toHaveBeenCalledWith({
      sessionId: expect.anything(),
      sessionFile: "",
      cwd: "/work",
      toolNames: ["read", "edit"],
      source: "scheduled",
      options: {
        sandboxPolicy: { mode: "read-only", approval: "ask" },
        model: { provider: "openai", modelId: "gpt-5" },
        thinkingLevel: "high",
      },
    });
  });

  it("terminating after a config change clears the mapping so the next prompt rebuilds", async () => {
    saveOpenApiExecutionConfig("/work", { sandboxPolicy: { mode: "workspace-write", approval: "ask" } });
    const wrapper = fakeWrapper({ isAlive: true });
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
    await prompt(rpcOpenApiPort, { prompt: "first" }, tokenFor("/work"));
    expect(sessionMapping()["/work"]?.sessionId).toBe("real-1");

    rpcMocks.getRpcSession.mockReturnValue(wrapper);
    const { changed } = saveOpenApiExecutionConfig("/work", {
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
    expect(changed).toBe(true);
    terminateOpenApiSession("/work");

    expect(wrapper.destroy).toHaveBeenCalledTimes(1);
    expect(sessionMapping()["/work"]).toBeUndefined();

    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: fakeWrapper(), realSessionId: "real-2" });
    await prompt(rpcOpenApiPort, { prompt: "second" }, tokenFor("/work"));

    expect(rpcMocks.startSessionRuntime).toHaveBeenCalledTimes(2);
  });

  it("terminating also clears a stale mapping whose session is no longer alive", () => {
    rpcMocks.getRpcSession.mockReturnValue(undefined);
    const file = dataPath("open-api-sessions.json");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ "/work": { sessionId: "dead-1", sessionFile: "" } }),
      "utf8",
    );

    terminateOpenApiSession("/work");

    expect(sessionMapping()["/work"]).toBeUndefined();
  });

  it("keeps the live session across an unchanged config save", async () => {
    saveOpenApiExecutionConfig("/work", { sandboxPolicy: { mode: "workspace-write", approval: "ask" } });
    const { changed } = saveOpenApiExecutionConfig("/work", { permissionMode: "auto_deny" });
    expect(changed).toBe(false);

    const wrapper = fakeWrapper({ isAlive: true });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);
    const file = dataPath("open-api-sessions.json");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ "/work": { sessionId: "live-1", sessionFile: "" } }),
      "utf8",
    );

    const res = await prompt(rpcOpenApiPort, { prompt: "hi" }, tokenFor("/work"));

    expect(res.status).toBe(202);
    expect(rpcMocks.startSessionRuntime).not.toHaveBeenCalled();
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });
});

describe("open api status", () => {
  it("does not start a session for a cwd that never had one", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");

    const res = await handleOpenApiStatus(bearerRequest("GET", "/api/open/status", token), port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      isRunning: false,
      phase: null,
      lastAssistantMessage: null,
      contextUsage: null,
    });
    expect(port.ensuredCwds).toEqual([]);
  });

  it("returns the session status snapshot", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "hi" }, token);
    port.sessionOf("/work").startTurn("streaming");
    port.sessionOf("/work").lastAssistantMessage = { text: "done", stopReason: "turn_end", error: null };
    port.sessionOf("/work").contextUsage = { percent: 12.5, contextWindow: 200000, tokens: 25000 };

    const res = await handleOpenApiStatus(bearerRequest("GET", "/api/open/status", token), port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      isRunning: true,
      phase: "streaming",
      lastAssistantMessage: { text: "done", stopReason: "turn_end", error: null },
      contextUsage: { percent: 12.5, contextWindow: 200000, tokens: 25000 },
    });
  });

  it("reports an idle session with a null phase", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "hi" }, token);

    const res = await handleOpenApiStatus(bearerRequest("GET", "/api/open/status", token), port);

    expect(await res.json()).toMatchObject({ isRunning: false, phase: null });
  });
});

describe("open api abort", () => {
  it("aborts the running turn", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");
    await prompt(port, { prompt: "hi" }, token);
    const session = port.sessionOf("/work");
    session.startTurn("streaming");

    const res = await handleOpenApiAbort(bearerRequest("POST", "/api/open/abort", token), port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ aborted: true });
    expect(session.actions).toContain("abort");
  });

  it("does not start a session just to answer an abort for a cwd without one", async () => {
    const port = new FakePort();
    const token = tokenFor("/work");

    const res = await handleOpenApiAbort(bearerRequest("POST", "/api/open/abort", token), port);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ aborted: false });
    expect(port.ensuredCwds).toEqual([]);
  });
});
