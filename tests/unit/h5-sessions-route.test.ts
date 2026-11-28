import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readerMocks = vi.hoisted(() => ({
  listAllSessionsHeaderOnly: vi.fn(),
}));

const subagentMocks = vi.hoisted(() => ({
  listSubagentChildSessionIds: vi.fn(),
}));

const rpcMocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
}));

vi.mock("@/lib/server/session-reader", () => ({
  listAllSessionsHeaderOnly: readerMocks.listAllSessionsHeaderOnly,
}));

vi.mock("@/lib/server/subagent-store", () => ({
  listSubagentChildSessionIds: subagentMocks.listSubagentChildSessionIds,
}));

vi.mock("@/lib/server/rpc-manager", () => ({
  getRpcSession: rpcMocks.getRpcSession,
}));

import { GET } from "@/app/api/h5/[slug]/sessions/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";
import type { SessionInfo } from "@/lib/shared/types";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-sessions-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  readerMocks.listAllSessionsHeaderOnly.mockReset();
  subagentMocks.listSubagentChildSessionIds.mockReset().mockReturnValue([]);
  rpcMocks.getRpcSession.mockReset().mockReturnValue(undefined);
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function slugFor(cwd: string): string {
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

function request(path: string): Request {
  return new Request(`http://localhost:30143${path}`);
}

describe("h5 session list route", () => {
  it("lists only the channel's own cwd", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "mine", cwd: "/work/demo", name: "Morning" }),
      session({ id: "other", cwd: "/work/elsewhere" }),
    ]);

    const res = await GET(request(`/api/h5/${slug}/sessions`), { params: Promise.resolve({ slug }) });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sessions.map((row: { id: string }) => row.id)).toEqual(["mine"]);
    expect(body.sessions[0]).toEqual({
      id: "mine",
      cwd: "/work/demo",
      name: "Morning",
      created: "2026-03-01T00:00:00.000Z",
      modified: "2026-03-01T00:00:00.000Z",
      messageCount: 2,
      firstMessage: "hello",
      source: "web",
      running: false,
    });
  });

  it("keeps the sessions a visitor may resume and drops the unattended ones", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "web-source", cwd: "/work/demo", source: "web" }),
      session({ id: "old-without-source", cwd: "/work/demo" }),
      session({ id: "h5-source", cwd: "/work/demo", source: "h5", modified: "2026-03-03T00:00:00.000Z" }),
      session({ id: "assistant", cwd: "/work/demo", assistant: true }),
      session({ id: "subagent-child", cwd: "/work/demo" }),
    ]);
    subagentMocks.listSubagentChildSessionIds.mockReturnValue(["subagent-child"]);

    const res = await GET(request(`/api/h5/${slug}/sessions`), { params: Promise.resolve({ slug }) });

    const body = await res.json();
    expect(body.sessions.map((row: { id: string }) => row.id)).toEqual([
      "h5-source",
      "web-source",
      "old-without-source",
    ]);
    expect(body.sessions.map((row: { source: string }) => row.source)).toEqual([
      "h5",
      "web",
      "web",
    ]);
  });

  it("marks the sessions that are running right now", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "busy", cwd: "/work/demo" }),
      session({ id: "quiet", cwd: "/work/demo" }),
    ]);
    rpcMocks.getRpcSession.mockImplementation((id: string) =>
      id === "busy" ? { isRunning: () => true } : undefined,
    );

    const res = await GET(request(`/api/h5/${slug}/sessions`), { params: Promise.resolve({ slug }) });

    const body = await res.json();
    expect(body.sessions.map((row: { running: boolean }) => row.running)).toEqual([true, false]);
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await GET(request("/api/h5/nope/sessions"), {
      params: Promise.resolve({ slug: "nope" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    expect(readerMocks.listAllSessionsHeaderOnly).not.toHaveBeenCalled();
  });
});
