import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readerMocks = vi.hoisted(() => ({
  listAllSessionsHeaderOnly: vi.fn(),
  resolveSessionPath: vi.fn(),
}));

const subagentMocks = vi.hoisted(() => ({
  listSubagentChildSessionIds: vi.fn(),
}));

const rpcMocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-reader", () => ({
  listAllSessionsHeaderOnly: readerMocks.listAllSessionsHeaderOnly,
  resolveSessionPath: readerMocks.resolveSessionPath,
}));

vi.mock("@/lib/server/subagent-store", () => ({
  listSubagentChildSessionIds: subagentMocks.listSubagentChildSessionIds,
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: rpcMocks.startSessionRuntime,
}));

vi.mock("@/lib/server/session-registry", () => ({
  getRpcSession: rpcMocks.getRpcSession,
}));

import {
  handleH5Bind,
  handleH5NewSession,
  handleH5Unbind,
  releaseIdleH5Sessions,
} from "@/lib/server/open-management/h5-service";
import {
  boundInstanceOf,
  readH5SessionMapping,
  writeH5SessionMapping,
} from "@/lib/server/open-management/h5-sessions";
import { registerH5Instance } from "@/lib/server/open-management/h5-instances";
import { releaseH5InstanceBinding } from "@/lib/server/open-management/h5-service";
import { enableH5Entry, readH5Config, saveH5Config } from "@/lib/server/open-api/credentials";
import { readSessionSandboxPolicy, writeSessionSandboxPolicy } from "@/lib/server/session-sandbox-policy";
import { H5_IDLE_RELEASE_MS } from "@/lib/shared/h5-limits";
import type { SessionInfo } from "@/lib/shared/types";

const FULL_ACCESS = { mode: "full-access", approval: "ask" } as const;

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-binding-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  readerMocks.listAllSessionsHeaderOnly.mockReset().mockResolvedValue([]);
  readerMocks.resolveSessionPath.mockReset().mockImplementation(async (id: string) => `/sessions/${id}.jsonl`);
  subagentMocks.listSubagentChildSessionIds.mockReset().mockReturnValue([]);
  rpcMocks.getRpcSession.mockReset().mockReturnValue(undefined);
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

function session(overrides: Partial<SessionInfo> & { id: string; cwd: string }): SessionInfo {
  return {
    path: `/sessions/${overrides.id}.jsonl`,
    created: "2026-03-01T00:00:00.000Z",
    modified: "2026-03-01T00:00:00.000Z",
    messageCount: 2,
    firstMessage: "hello",
    running: false,
    ...overrides,
  };
}

function listOf(...sessions: SessionInfo[]): void {
  readerMocks.listAllSessionsHeaderOnly.mockResolvedValue(sessions);
}

function post(path: string, body?: unknown): Request {
  return new Request(`http://localhost:30143${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

function fakeWrapper(overrides: Record<string, unknown> = {}) {
  const wrapper = {
    sessionFile: "/sessions/live.jsonl",
    sandboxMode: "full-access",
    isAlive: () => true,
    isRunning: () => false,
    snapshotPendingGates: () => [],
    onEvent: () => () => {},
    send: vi.fn(async () => ({})),
    destroy: vi.fn(),
    applyTransientSandboxMode: vi.fn((mode: string) => {
      wrapper.sandboxMode = mode;
    }),
    gates: { clearSessionMemo: vi.fn() },
    ...overrides,
  };
  return wrapper;
}

function writeRawMapping(slug: string, instanceId: string, mapping: Record<string, unknown>): void {
  const file = join(dataDir, "open-management-h5-sessions.json");
  const store = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>)
    : {};
  store[slug] = { ...(store[slug] ?? {}), [instanceId]: mapping };
  writeFileSync(file, JSON.stringify(store));
}

describe("h5 session binding", () => {
  it("binds a session of the channel's own cwd", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));

    const res = await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sessionId: "s1" });
    expect(readH5SessionMapping(slug, "i1")).toMatchObject({
      sessionId: "s1",
      sessionFile: "/sessions/s1.jsonl",
      source: "web",
    });
  });

  it("refuses a session another live page instance is holding", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));
    registerH5Instance(slug, "i1");

    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);
    const second = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i2", sessionId: "s1" }),
      slug,
    );

    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "session_in_use" });
    expect(readH5SessionMapping(slug, "i2")).toBeNull();
    expect(boundInstanceOf(slug, "s1")).toBe("i1");
  });

  it("takes the session over once the page holding it is gone", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));
    registerH5Instance(slug, "i1", 1);
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/sessions/s1.jsonl",
      source: "web",
    });

    const takeover = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i2", sessionId: "s1" }),
      slug,
    );

    expect(takeover.status).toBe(200);
    expect(readH5SessionMapping(slug, "i2")?.sessionId).toBe("s1");
    expect(readH5SessionMapping(slug, "i1")).toBeNull();
    expect(boundInstanceOf(slug, "s1")).toBe("i2");

    const third = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i3", sessionId: "s1" }),
      slug,
    );
    expect(third.status).toBe(409);
  });

  it("lets the same page instance rebind the session it already holds", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));

    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);
    const again = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }),
      slug,
    );

    expect(again.status).toBe(200);
  });

  it("answers a session outside the channel cwd as unknown", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "elsewhere", cwd: "/work/other" }), session({ id: "hidden", cwd, assistant: true }));

    const outside = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "elsewhere" }),
      slug,
    );
    const hidden = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "hidden" }),
      slug,
    );

    expect(outside.status).toBe(404);
    expect(await outside.json()).toEqual({ error: "session_not_found" });
    expect(hidden.status).toBe(404);
    expect(readH5SessionMapping(slug, "i1")).toBeNull();
  });

  it("rejects a request without an instance or a session id", async () => {
    const slug = channelFor("/work/demo");

    const noInstance = await handleH5Bind(post(`/api/h5/${slug}/bind`, { sessionId: "s1" }), slug);
    const noSession = await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1" }), slug);

    expect(noInstance.status).toBe(400);
    expect(await noInstance.json()).toEqual({ invalid_request: "instance" });
    expect(noSession.status).toBe(400);
    expect(await noSession.json()).toEqual({ invalid_request: "session" });
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await handleH5Bind(post("/api/h5/nope/bind", { instance: "i1", sessionId: "s1" }), "nope");

    expect(res.status).toBe(404);
  });
});

describe("h5 session switching", () => {
  it("unbinds without destroying the session it leaves behind", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }), session({ id: "s2", cwd }));
    const first = fakeWrapper();
    rpcMocks.getRpcSession.mockImplementation((id: string) => (id === "s1" ? first : undefined));
    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);

    const switched = await handleH5Bind(
      post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s2" }),
      slug,
    );

    expect(switched.status).toBe(200);
    expect(readH5SessionMapping(slug, "i1")?.sessionId).toBe("s2");
    expect(first.destroy).not.toHaveBeenCalled();
    expect(boundInstanceOf(slug, "s1")).toBeNull();
  });

  it("unbinds on request and keeps the session alive", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));
    const live = fakeWrapper();
    rpcMocks.getRpcSession.mockReturnValue(live);
    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);

    const res = await handleH5Unbind(post(`/api/h5/${slug}/unbind`, { instance: "i1" }), slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unbound: "s1" });
    expect(readH5SessionMapping(slug, "i1")).toBeNull();
    expect(live.destroy).not.toHaveBeenCalled();
  });

  it("answers unbind on an instance that holds nothing", async () => {
    const slug = channelFor("/work/demo");

    const res = await handleH5Unbind(post(`/api/h5/${slug}/unbind`, { instance: "i9" }), slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unbound: null });
  });
});

describe("h5 new conversation", () => {
  it("creates an h5 sourced session and binds it to the page", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    saveH5Config(cwd, { toolNames: ["read"], permissionMode: "confirm" });
    const created = fakeWrapper({ sessionFile: "/sessions/new.jsonl" });
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: created, realSessionId: "new-1" });

    const res = await handleH5NewSession(post(`/api/h5/${slug}/new`, { instance: "i1" }), slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sessionId: "new-1" });
    const args = rpcMocks.startSessionRuntime.mock.calls[0][0];
    expect(args.sessionFile).toBe("");
    expect(args.cwd).toBe(cwd);
    expect(args.toolNames).toEqual(["read"]);
    expect(args.source).toBe("h5");
    expect(readH5SessionMapping(slug, "i1")).toMatchObject({
      sessionId: "new-1",
      sessionFile: "/sessions/new.jsonl",
      source: "h5",
    });
  });

  it("drops the session it leaves behind without killing it", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    writeH5SessionMapping(slug, "i1", { sessionId: "old", sessionFile: "/sessions/old.jsonl" });
    const previous = fakeWrapper();
    const created = fakeWrapper();
    rpcMocks.getRpcSession.mockImplementation((id: string) => (id === "old" ? previous : undefined));
    rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: created, realSessionId: "new-1" });

    await handleH5NewSession(post(`/api/h5/${slug}/new`, { instance: "i1" }), slug);

    expect(readH5SessionMapping(slug, "i1")?.sessionId).toBe("new-1");
    expect(previous.destroy).not.toHaveBeenCalled();
  });

  it("turns away a page beyond the concurrency slots", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    for (let i = 0; i < 5; i += 1) registerH5Instance(slug, `i${i}`);

    const res = await handleH5NewSession(post(`/api/h5/${slug}/new`, { instance: "late" }), slug);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "busy" });
    expect(rpcMocks.startSessionRuntime).not.toHaveBeenCalled();
  });
});

describe("h5 permission mode on binding", () => {
  it("runs a fully open session on the channel mode without writing the disk", async () => {
    const cwd = "/work/full-open";
    const slug = channelFor(cwd);
    saveH5Config(cwd, { permissionMode: "confirm", toolNames: ["read"] });
    listOf(session({ id: "open", cwd }));
    writeSessionSandboxPolicy("open", FULL_ACCESS);
    const live = fakeWrapper({ sandboxMode: "full-access" });
    rpcMocks.getRpcSession.mockReturnValue(live);

    const res = await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "open" }), slug);

    expect(res.status).toBe(200);
    expect(live.sandboxMode).toBe("workspace-write");
    expect(live.send).not.toHaveBeenCalled();
    expect(readSessionSandboxPolicy("open")).toEqual(FULL_ACCESS);
  });

  it("forgets the remembered allow-similar rules of the session it takes over", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "s1", cwd }));
    const live = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(live);

    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "s1" }), slug);

    expect(live.gates.clearSessionMemo).toHaveBeenCalled();
  });

  it("hands the session back to its stored mode when the page unbinds", async () => {
    const cwd = "/work/demo";
    const slug = channelFor(cwd);
    listOf(session({ id: "session-1", cwd }));
    writeSessionSandboxPolicy("session-1", FULL_ACCESS);
    const live = fakeWrapper({ sandboxMode: "full-access" });
    rpcMocks.getRpcSession.mockReturnValue(live);
    await handleH5Bind(post(`/api/h5/${slug}/bind`, { instance: "i1", sessionId: "session-1" }), slug);
    expect(live.sandboxMode).toBe("workspace-write");

    await handleH5Unbind(post(`/api/h5/${slug}/unbind`, { instance: "i1" }), slug);

    expect(live.sandboxMode).toBe("full-access");
    expect(readSessionSandboxPolicy("session-1")).toEqual(FULL_ACCESS);
  });
});

describe("h5 idle sweep", () => {
  const stale = 1_000_000;

  it("releases an idle h5 session nobody is holding", () => {
    const slug = channelFor("/work/demo");
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt: stale,
    });
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS)).toEqual(["s1"]);
    expect(wrapper.destroy).toHaveBeenCalled();
  });

  it("leaves the session of a page that is still connected", () => {
    const slug = channelFor("/work/demo");
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt: stale,
    });
    registerH5Instance(slug, "i1", stale + H5_IDLE_RELEASE_MS - 1000);
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS)).toEqual([]);
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("never destroys a web session over h5 idleness", () => {
    const slug = channelFor("/work/demo");
    listOf(session({ id: "web-one", cwd: "/work/demo" }));
    writeH5SessionMapping(slug, "i1", {
      sessionId: "web-one",
      sessionFile: "/tmp/web-one.jsonl",
      source: "web",
      lastActiveAt: stale,
    });
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS)).toEqual([]);
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("unbinds an idle web session and hands it back its stored mode", () => {
    const slug = channelFor("/work/demo");
    listOf(session({ id: "web-one", cwd: "/work/demo" }));
    writeH5SessionMapping(slug, "i1", {
      sessionId: "web-one",
      sessionFile: "/tmp/web-one.jsonl",
      source: "web",
      lastActiveAt: stale,
    });
    writeSessionSandboxPolicy("web-one", FULL_ACCESS);
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS);

    expect(readH5SessionMapping(slug, "i1")).toBeNull();
    expect(wrapper.destroy).not.toHaveBeenCalled();
    expect(wrapper.sandboxMode).toBe("full-access");
  });

  it("reads a mapping without a source as a web session", () => {
    const slug = channelFor("/work/demo");
    listOf(session({ id: "legacy", cwd: "/work/demo" }));
    writeRawMapping(slug, "i1", {
      sessionId: "legacy",
      sessionFile: "/tmp/legacy.jsonl",
      lastActiveAt: stale,
    });
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS)).toEqual([]);
    expect(wrapper.destroy).not.toHaveBeenCalled();
    expect(readH5SessionMapping(slug, "i1")).toBeNull();
  });

  it("keeps an idle web session bound while it is still running", () => {
    const slug = channelFor("/work/demo");
    listOf(session({ id: "web-one", cwd: "/work/demo" }));
    writeH5SessionMapping(slug, "i1", {
      sessionId: "web-one",
      sessionFile: "/tmp/web-one.jsonl",
      source: "web",
      lastActiveAt: stale,
    });
    const wrapper = fakeWrapper({ isRunning: () => true });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseIdleH5Sessions(stale + H5_IDLE_RELEASE_MS)).toEqual([]);
    expect(readH5SessionMapping(slug, "i1")).not.toBeNull();
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("drops the binding of a page that left", () => {
    const slug = channelFor("/work/demo");
    writeH5SessionMapping(slug, "i1", {
      sessionId: "session-1",
      sessionFile: "/tmp/s1.jsonl",
      source: "web",
    });
    writeSessionSandboxPolicy("session-1", FULL_ACCESS);
    const wrapper = fakeWrapper({ sandboxMode: "workspace-write" });
    rpcMocks.getRpcSession.mockReturnValue(wrapper);

    expect(releaseH5InstanceBinding(slug, "i1")).toBe("session-1");

    expect(readH5SessionMapping(slug, "i1")).toBeNull();
    expect(wrapper.sandboxMode).toBe("full-access");
    expect(wrapper.destroy).not.toHaveBeenCalled();
  });

  it("keeps the binding of a fresh h5 session the page can reopen", () => {
    const slug = channelFor("/work/demo");
    writeH5SessionMapping(slug, "i1", {
      sessionId: "s1",
      sessionFile: "/tmp/s1.jsonl",
      source: "h5",
      lastActiveAt: Date.now(),
    });
    rpcMocks.getRpcSession.mockReturnValue(fakeWrapper({ permissionMode: "confirm" }));

    releaseIdleH5Sessions(Date.now());

    expect(readH5SessionMapping(slug, "i1")).toMatchObject({ sessionId: "s1" });
    expect(readH5Config("/work/demo").slug).toBe(slug);
  });
});
