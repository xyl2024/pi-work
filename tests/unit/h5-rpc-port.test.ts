import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-registry", () => ({
  getRpcSession: rpcMocks.getRpcSession,
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: rpcMocks.startSessionRuntime,
}));

import {
  onH5SessionEnded,
  releaseIdleH5Sessions,
  rpcH5SessionPort,
  terminateH5Sessions,
} from "@/lib/server/open-management/h5-service";
import { H5_IDLE_RELEASE_MS } from "@/lib/shared/h5-limits";
import {
  activeH5SessionCount,
  readH5SessionMapping,
  writeH5SessionMapping,
} from "@/lib/server/open-management/h5-sessions";
import {
  registerH5Instance,
  activeH5InstanceCount,
} from "@/lib/server/open-management/h5-instances";
import { enableH5Entry, readH5Config, saveH5Config } from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-rpc-port-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  rpcMocks.getRpcSession.mockReset();
  rpcMocks.startSessionRuntime.mockReset();
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function channelFor(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

describe("h5 idle release", () => {
  function fakeWrapper(overrides: Record<string, unknown> = {}) {
    return {
      isAlive: () => true,
      isRunning: () => false,
      snapshotPendingGates: () => [],
      onEvent: () => () => {},
      destroy: vi.fn(),
      ...overrides,
    };
  }

  it("releases an idle rpc session but keeps the mapping", () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    const staleAt = 1_000_000;
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt: staleAt,
    });
    const wrapper = fakeWrapper();
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    const released = releaseIdleH5Sessions(staleAt + H5_IDLE_RELEASE_MS);

    expect(H5_IDLE_RELEASE_MS).toBe(30 * 60 * 1000);
    expect(released).toEqual(["s1"]);
    expect(readH5SessionMapping(slug, "i1")).toMatchObject({
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
    });
  });

  it("keeps a session that is still young", () => {
    const slug = channelFor("/work/demo");
    const lastActiveAt = 2_000_000;
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt,
    });
    const wrapper = fakeWrapper();
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(lastActiveAt + H5_IDLE_RELEASE_MS - 1)).toEqual([]);
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("does not count a session with a pending confirmation as idle", () => {
    const slug = channelFor("/work/demo");
    const lastActiveAt = 3_000_000;
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt,
    });
    const wrapper = fakeWrapper({
      snapshotPendingGates: () => [{ type: "permission_request" }],
    });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(lastActiveAt + H5_IDLE_RELEASE_MS)).toEqual([]);
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("does not count a running session as idle", () => {
    const slug = channelFor("/work/demo");
    const lastActiveAt = 4_000_000;
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt,
    });
    const wrapper = fakeWrapper({ isRunning: () => true });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(lastActiveAt + H5_IDLE_RELEASE_MS)).toEqual([]);
  });

  it("tells the open page that the session was released", () => {
    const slug = channelFor("/work/demo");
    const lastActiveAt = 5_000_000;
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt,
    });
    rpcMocks.getRpcSession.mockReturnValue(fakeWrapper());
    const listener = vi.fn();
    const off = onH5SessionEnded("s1", listener);

    releaseIdleH5Sessions(lastActiveAt + H5_IDLE_RELEASE_MS);
    off();

    expect(listener).toHaveBeenCalledWith("released");
  });
});

describe("h5 session reopening", () => {
  it("reopens the mapped session file so the context continues", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    const sessionFile = join(dataDir, "s1.jsonl");
    writeFileSync(sessionFile, "");
    writeH5SessionMapping(slug, "i1", { sessionId: "s1", sessionFile });
    const wrapper = {
      sessionFile,
      isAlive: () => true,
      isRunning: () => false,
      snapshotPendingGates: () => [],
      onEvent: () => () => {},
      send: vi.fn(async () => ({})),
    };
    rpcMocks.getRpcSession.mockReturnValue(undefined);
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "s1" });

    const session = await rpcH5SessionPort.ensureSession({
      key: { slug, instanceId: "i1" },
      cwd,
      config: readH5Config(cwd),
    });

    expect(rpcMocks.startSessionRuntime.mock.calls[0][0]).toMatchObject({
      sessionId: "s1",
      sessionFile,
    });
    expect(rpcMocks.startSessionRuntime.mock.calls[0][0].options).not.toHaveProperty("sandboxPolicy");
    expect(session.sessionId).toBe("s1");
    expect(readH5SessionMapping(slug, "i1")?.sessionId).toBe("s1");
  });
});

describe("h5 session termination", () => {
  it("kills every rpc session of the cwd and clears the mapping", () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    writeH5SessionMapping(slug, "i1", { sessionId: "s1", sessionFile: "/tmp/s1.jsonl" });
    writeH5SessionMapping(slug, "i2", { sessionId: "s2", sessionFile: "/tmp/s2.jsonl" });
    registerH5Instance(slug, "i1");
    registerH5Instance(slug, "i2");
    expect(activeH5SessionCount(cwd)).toBe(2);

    rpcMocks.getRpcSession.mockReturnValue({ isAlive: () => true, destroy: () => {} });
    const listener = vi.fn();
    const off = onH5SessionEnded("s1", listener);

    terminateH5Sessions(cwd);
    off();

    expect(listener).toHaveBeenCalledWith("terminated");
    expect(activeH5SessionCount(cwd)).toBe(0);
    expect(activeH5InstanceCount(slug)).toBe(0);
    expect(readH5SessionMapping(slug, "i1")).toBeNull();
    expect(readH5Config(cwd).slug).toBe(slug);
  });
});

describe("rpc h5 port", () => {
  it("starts a foreground h5 session on the channel permission mode", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    saveH5Config(cwd, {
      allowedModels: [{ provider: "anthropic", modelId: "claude" }],
      toolNames: ["read"],
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      thinkingLevel: "low",
    });
    const send = vi.fn(async () => ({}));
    const wrapper = {
      sessionFile: "/tmp/h5.jsonl",
      isAlive: () => true,
      isRunning: () => false,
      snapshotPendingGates: () => [],
      send,
    };
    rpcMocks.getRpcSession.mockReturnValue(undefined);
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "s9" });

    const session = await rpcH5SessionPort.ensureSession({
      key: { slug, instanceId: "i1" },
      cwd,
      config: readH5Config(cwd),
    });

    const args = rpcMocks.startSessionRuntime.mock.calls[0][0];
    expect(args.cwd).toBe(cwd);
    expect(args.toolNames).toEqual(["read"]);
    expect(args.source).toBe("h5");
    expect(args.options).toMatchObject({
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      model: { provider: "anthropic", modelId: "claude" },
      thinkingLevel: "low",
      persistToolSelection: true,
    });
    expect(send).not.toHaveBeenCalled();
    expect(session.sessionId).toBe("s9");
    expect(readH5SessionMapping(slug, "i1")).toMatchObject({
      sessionId: "s9",
      sessionFile: "/tmp/h5.jsonl",
    });
  });

  it("leaves the model to the default when the whitelist is open", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    saveH5Config(cwd, { allowedModels: null, toolNames: ["read", "bash"], thinkingLevel: null });
    const wrapper = {
      sessionFile: "/tmp/h5.jsonl",
      isAlive: () => true,
      isRunning: () => false,
      snapshotPendingGates: () => [],
      send: vi.fn(async () => ({})),
    };
    rpcMocks.getRpcSession.mockReturnValue(undefined);
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "s9" });

    await rpcH5SessionPort.ensureSession({
      key: { slug, instanceId: "i1" },
      cwd,
      config: readH5Config(cwd),
    });

    const options = rpcMocks.startSessionRuntime.mock.calls[0][0].options;
    expect(options).not.toHaveProperty("model");
    expect(options).not.toHaveProperty("thinkingLevel");
    expect(rpcMocks.startSessionRuntime.mock.calls[0][0].toolNames).toEqual(["read", "bash"]);
  });

  it("sends the model switch to the live rpc session", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    writeH5SessionMapping(slug, "i1", { sessionId: "s9", sessionFile: "/tmp/h5.jsonl" });
    const send = vi.fn(async () => ({}));
    rpcMocks.getRpcSession.mockReturnValue({
      sessionFile: "/tmp/h5.jsonl",
      isAlive: () => true,
      isRunning: () => false,
      snapshotPendingGates: () => [],
      send,
    });

    const session = await rpcH5SessionPort.findSession({ slug, instanceId: "i1" });
    await session?.setModel({ provider: "openai", modelId: "gpt-5" });

    expect(send).toHaveBeenCalledWith({ type: "set_model", provider: "openai", modelId: "gpt-5" });
  });
});
