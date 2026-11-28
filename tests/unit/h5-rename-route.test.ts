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

const sessionMocks = vi.hoisted(() => ({
  renameSession: vi.fn(),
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

vi.mock("@/lib/server/sessions", () => ({
  renameSession: sessionMocks.renameSession,
}));

import { POST } from "@/app/api/h5/[slug]/rename/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";
import type { SessionInfo } from "@/lib/shared/types";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-rename-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  readerMocks.listAllSessionsHeaderOnly.mockReset().mockResolvedValue([]);
  subagentMocks.listSubagentChildSessionIds.mockReset().mockReturnValue([]);
  rpcMocks.getRpcSession.mockReset().mockReturnValue(undefined);
  sessionMocks.renameSession.mockReset().mockImplementation(async (id: string) => ({
    filePath: `/sessions/${id}.jsonl`,
  }));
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

function request(path: string, body: unknown): Request {
  return new Request(`http://localhost:30143${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rename(slug: string, body: unknown): Promise<Response> {
  return POST(request(`/api/h5/${slug}/rename`, body), { params: Promise.resolve({ slug }) });
}

describe("h5 session rename route", () => {
  it("renames a session of the channel's own cwd", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "mine", cwd: "/work/demo", source: "web" }),
    ]);

    const res = await rename(slug, { sessionId: "mine", name: "Morning" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sessionMocks.renameSession).toHaveBeenCalledWith("mine", "Morning");
  });

  it("refuses a session outside the channel cwd", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "elsewhere", cwd: "/work/other" }),
    ]);

    const res = await rename(slug, { sessionId: "elsewhere", name: "Morning" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "session_not_found" });
    expect(sessionMocks.renameSession).not.toHaveBeenCalled();
  });

  it("refuses a session the visitor cannot see", async () => {
    const slug = slugFor("/work/demo");
    readerMocks.listAllSessionsHeaderOnly.mockResolvedValue([
      session({ id: "assistant", cwd: "/work/demo", assistant: true }),
      session({ id: "scheduled", cwd: "/work/demo", source: "scheduled" }),
      session({ id: "child", cwd: "/work/demo" }),
    ]);
    subagentMocks.listSubagentChildSessionIds.mockReturnValue(["child"]);

    for (const sessionId of ["assistant", "scheduled", "child"]) {
      const res = await rename(slug, { sessionId, name: "Morning" });
      expect(res.status).toBe(404);
    }
    expect(sessionMocks.renameSession).not.toHaveBeenCalled();
  });

  it("refuses a request without a session id or a name", async () => {
    const slug = slugFor("/work/demo");

    const noSession = await rename(slug, { name: "Morning" });
    const noName = await rename(slug, { sessionId: "mine" });

    expect(noSession.status).toBe(400);
    expect(noName.status).toBe(400);
    expect(sessionMocks.renameSession).not.toHaveBeenCalled();
  });

  it("404s for a slug whose channel is not open", async () => {
    const res = await rename("nope", { sessionId: "mine", name: "Morning" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
