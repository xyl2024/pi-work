import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-registry", () => ({
  getRpcSession: mocks.getRpcSession,
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: mocks.startSessionRuntime,
}));

import { rpcOpenApiPort } from "@/lib/server/open-api/open-api-service";
import { saveOpenApiExecutionConfig } from "@/lib/server/open-api/credentials";
import { dataPath } from "@/lib/server/data-dir";
import { readConfig, writeConfig } from "@/lib/server/config";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-rpc-port-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  mocks.getRpcSession.mockReturnValue(undefined);
  mocks.startSessionRuntime.mockReset();
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function lastAssistantOf(messages: unknown[]): unknown {
  return (
    [...messages]
      .reverse()
      .find(
        (message) => !!message && typeof message === "object" && (message as { role?: unknown }).role === "assistant",
      ) ?? null
  );
}

function fakeWrapper(
  overrides: {
    isAlive?: boolean;
    isRunning?: boolean;
    isCompacting?: boolean;
    pendingGates?: unknown[];
    messages?: unknown[];
    contextUsage?: { percent: number | null; contextWindow: number; tokens: number | null };
    sessionFile?: string;
  } = {},
) {
  return {
    isAlive: () => overrides.isAlive ?? false,
    isRunning: () => overrides.isRunning ?? false,
    isCompacting: () => overrides.isCompacting ?? false,
    lastAssistantMessage: () => lastAssistantOf(overrides.messages ?? []),
    snapshotPendingGates: () => overrides.pendingGates ?? [],
    getContextUsage: () => overrides.contextUsage,
    sessionFile: overrides.sessionFile ?? "/sessions/open.jsonl",
    send: vi.fn().mockResolvedValue(null),
  };
}

function writeMapping(cwd: string, mapping: { sessionId: string; sessionFile: string }): void {
  const file = dataPath("open-api-sessions.json");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, JSON.stringify({ [cwd]: mapping }), "utf8");
}

function readMapping(): Record<string, { sessionId: string; sessionFile: string }> {
  const file = dataPath("open-api-sessions.json");
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8"));
}

describe("rpc open api port session creation", () => {
  it("starts a new session with the highest permissive mode and scheduled source", async () => {
    const wrapper = fakeWrapper({ sessionFile: "/sessions/new.jsonl" });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });

    const session = await rpcOpenApiPort.ensureSession("/work");

    expect(session).toBeDefined();
    expect(mocks.startSessionRuntime).toHaveBeenCalledWith({
      sessionId: expect.stringMatching(/^__open_api__/),
      sessionFile: "",
      cwd: "/work",
      source: "scheduled",
      options: { sandboxPolicy: { mode: "full-access", approval: "never" } },
    });
    expect(readMapping()["/work"]).toEqual({
      sessionId: "real-1",
      sessionFile: "/sessions/new.jsonl",
    });
  });

  it("reuses the mapped session file when no live session exists", async () => {
    const keptFile = join(dataDir, "kept.jsonl");
    writeFileSync(keptFile, "{}");
    writeMapping("/work", { sessionId: "real-9", sessionFile: keptFile });
    mkdirSync(dataDir, { recursive: true });
    const reused = fakeWrapper({ sessionFile: "/sessions/kept.jsonl" });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: reused, realSessionId: "real-9" });

    await rpcOpenApiPort.ensureSession("/work");

    expect(mocks.startSessionRuntime).toHaveBeenCalledWith({
      sessionId: "real-9",
      sessionFile: keptFile,
      cwd: "/work",
      source: "scheduled",
      options: { sandboxPolicy: { mode: "full-access", approval: "never" } },
    });
  });

  it("applies the saved execution config when starting a session", async () => {
    saveOpenApiExecutionConfig("/work", {
      model: { provider: "openai", modelId: "gpt-5" },
      toolNames: ["read", "edit"],
      sandboxPolicy: { mode: "read-only", approval: "ask" },
      thinkingLevel: "high",
    });
    const wrapper = fakeWrapper({ sessionFile: "/sessions/new.jsonl" });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });

    await rpcOpenApiPort.ensureSession("/work");

    expect(mocks.startSessionRuntime).toHaveBeenCalledWith({
      sessionId: expect.stringMatching(/^__open_api__/),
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

  it("inherits the session default for unspecified model, tools, and thinking level", async () => {
    saveOpenApiExecutionConfig("/work", { sandboxPolicy: { mode: "read-only", approval: "ask" } });
    const wrapper = fakeWrapper({ sessionFile: "/sessions/new.jsonl" });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });

    await rpcOpenApiPort.ensureSession("/work");

    expect(mocks.startSessionRuntime).toHaveBeenCalledWith({
      sessionId: expect.anything(),
      sessionFile: "",
      cwd: "/work",
      source: "scheduled",
      options: { sandboxPolicy: { mode: "read-only", approval: "ask" } },
    });
  });

  it("returns the live session without touching the rpc manager start path", async () => {
    const live = fakeWrapper({ isAlive: true, sessionFile: "/sessions/live.jsonl" });
    mocks.getRpcSession.mockReturnValue(live);
    writeMapping("/work", { sessionId: "live-1", sessionFile: "/sessions/live.jsonl" });

    await rpcOpenApiPort.ensureSession("/work");

    expect(mocks.startSessionRuntime).not.toHaveBeenCalled();
  });
});

describe("rpc open api port session lookup", () => {
  it("finds a live session without starting a new one", async () => {
    const live = fakeWrapper({ isAlive: true, sessionFile: "/sessions/live.jsonl" });
    mocks.getRpcSession.mockReturnValue(live);
    writeMapping("/work", { sessionId: "live-1", sessionFile: "/sessions/live.jsonl" });

    const session = await rpcOpenApiPort.findSession("/work");

    expect(session).toBeDefined();
    expect(mocks.startSessionRuntime).not.toHaveBeenCalled();
  });

  it("returns null when the mapped session is not live, without starting anything", async () => {
    const keptFile = join(dataDir, "kept.jsonl");
    writeFileSync(keptFile, "{}");
    writeMapping("/work", { sessionId: "dead-1", sessionFile: keptFile });

    const session = await rpcOpenApiPort.findSession("/work");

    expect(session).toBeNull();
    expect(mocks.startSessionRuntime).not.toHaveBeenCalled();
  });

  it("returns null for a cwd without a mapping", async () => {
    expect(await rpcOpenApiPort.findSession("/never-opened")).toBeNull();
  });
});

describe("rpc open api port session state", () => {
  function portFor(wrapper: ReturnType<typeof fakeWrapper>) {
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
    return rpcOpenApiPort;
  }

  it("reports the permission gate phase when gates are pending", async () => {
    const wrapper = fakeWrapper({ isRunning: true, pendingGates: [{ type: "permission_request" }] });
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status()).toMatchObject({ isRunning: true, phase: "permission_gate" });
  });

  it("reports the compacting phase while the inner session compacts", async () => {
    const wrapper = fakeWrapper({ isRunning: true, isCompacting: true });
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status()).toMatchObject({ isRunning: true, phase: "compacting" });
  });

  it("reports the streaming phase for a plain running turn", async () => {
    const wrapper = fakeWrapper({ isRunning: true });
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status()).toMatchObject({ isRunning: true, phase: "streaming" });
  });

  it("reports an idle snapshot with a null phase when not running", async () => {
    const wrapper = fakeWrapper({ isRunning: false });
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status()).toMatchObject({ isRunning: false, phase: null });
  });

  it("maps the wrapper onto the status snapshot, taking the last assistant message", async () => {
    const wrapper = fakeWrapper({
      isRunning: false,
      messages: [
        { role: "assistant", content: [{ type: "text", text: "earlier" }], stopReason: "turn_end", errorMessage: null },
        { role: "user", content: "go on" },
        {
          role: "assistant",
          content: [{ type: "text", text: "final answer" }],
          stopReason: "aborted",
          errorMessage: "kaboom",
        },
      ],
      contextUsage: { percent: 5, contextWindow: 100000, tokens: 5000 },
    });
    const session = await portFor(wrapper).ensureSession("/work");

    expect(session.status()).toEqual({
      isRunning: false,
      phase: null,
      lastAssistantMessage: { text: "final answer", stopReason: "aborted", error: "kaboom" },
      contextUsage: { percent: 5, contextWindow: 100000, tokens: 5000 },
    });
  });

  it("returns a null last assistant message when the context has none", async () => {
    const wrapper = fakeWrapper({ messages: [] });
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status().lastAssistantMessage).toBeNull();
  });

  it("returns a null context usage when the wrapper has none", async () => {
    const wrapper = fakeWrapper({});
    const session = await portFor(wrapper).ensureSession("/work");
    expect(session.status().contextUsage).toBeNull();
  });
});

describe("rpc open api port commands", () => {
  it("sends prompt, steer, follow_up and abort commands through the wrapper", async () => {
    const wrapper = fakeWrapper();
    const session = await (() => {
      mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
      return rpcOpenApiPort.ensureSession("/work");
    })();

    await session.dispatchPrompt("go");
    await session.steer("nudge");
    await session.followUp("next");
    await session.abort();

    expect(wrapper.send).toHaveBeenNthCalledWith(1, {
      type: "prompt",
      message: "go",
      origin: { kind: "open-api", cwd: "/work", name: "work" },
    });
    expect(wrapper.send).toHaveBeenNthCalledWith(2, {
      type: "steer",
      message: "nudge",
      origin: { kind: "open-api", cwd: "/work", name: "work" },
    });
    expect(wrapper.send).toHaveBeenNthCalledWith(3, {
      type: "follow_up",
      message: "next",
      origin: { kind: "open-api", cwd: "/work", name: "work" },
    });
    expect(wrapper.send).toHaveBeenNthCalledWith(4, { type: "abort" });
  });

  it("snapshots the cwd alias as the open api origin name", async () => {
    writeConfig({ ...readConfig(), cwd_aliases: { "/work": "我的项目" } });
    const wrapper = fakeWrapper();
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
    const session = await rpcOpenApiPort.ensureSession("/work");

    await session.dispatchPrompt("go");

    expect(wrapper.send).toHaveBeenCalledWith({
      type: "prompt",
      message: "go",
      origin: { kind: "open-api", cwd: "/work", name: "我的项目" },
    });
  });

  it("resolves waitTurnEnd immediately when the session is idle", async () => {
    const wrapper = fakeWrapper({ isRunning: false });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
    const session = await rpcOpenApiPort.ensureSession("/work");
    await expect(session.waitTurnEnd(50)).resolves.toBe(true);
  });

  it("times out waitTurnEnd while the turn keeps running", async () => {
    const wrapper = fakeWrapper({ isRunning: true });
    mocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "real-1" });
    const session = await rpcOpenApiPort.ensureSession("/work");
    await expect(session.waitTurnEnd(20)).resolves.toBe(false);
  });
});
