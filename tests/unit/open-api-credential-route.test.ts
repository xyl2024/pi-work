import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startRpcSession: vi.fn(),
}));

vi.mock("@/lib/server/rpc-manager", () => ({
  getRpcSession: mocks.getRpcSession,
  startRpcSession: mocks.startRpcSession,
}));

import { GET, POST } from "@/app/api/open-api-credential/route";
import {
  readOpenApiEntry,
  resolveBearerCwd,
} from "@/lib/server/open-api/credentials";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-credential-route-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

const CWD = "/home/me/project";

function getReq(cwd: string | null): NextRequest {
  const url = cwd
    ? `http://localhost:30143/api/open-api-credential?cwd=${encodeURIComponent(cwd)}`
    : "http://localhost:30143/api/open-api-credential";
  return new NextRequest(url);
}

function postReq(cwd: string, action: string): NextRequest {
  return new NextRequest("http://localhost:30143/api/open-api-credential", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd, action }),
  });
}

const OTHER_CWD = "/home/me/other";

describe("GET /api/open-api-credential", () => {
  it("lists every configured entry when no cwd is given", async () => {
    await POST(postReq(CWD, "enable"));
    await POST(postReq(OTHER_CWD, "disable"));

    const res = await GET(getReq(null));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { entries: { cwd: string; enabled: boolean }[] };
    expect(body.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ cwd: CWD, enabled: true }),
        expect.objectContaining({ cwd: OTHER_CWD, enabled: false }),
      ]),
    );
    expect(body.entries).toHaveLength(2);
  });

  it("keeps disabled entries in the listing with their execution config", async () => {
    await POST(postReq(CWD, "enable"));
    await POST(postReq(CWD, "disable"));

    const res = await GET(getReq(null));
    const body = (await res.json()) as { entries: { cwd: string; enabled: boolean; executionConfig: unknown }[] };
    expect(body.entries).toEqual([
      expect.objectContaining({
        cwd: CWD,
        enabled: false,
        executionConfig: { model: null, toolNames: null, permissionMode: "full_access", thinkingLevel: null },
      }),
    ]);
  });

  it("reports disabled with no token for an unknown cwd", async () => {
    const res = await GET(getReq(CWD));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false, token: null, session: null, executionConfig: { model: null, toolNames: null, permissionMode: "full_access", thinkingLevel: null } });
  });

  it("reports the enabled entry with its token", async () => {
    await POST(postReq(CWD, "enable"));
    const entry = readOpenApiEntry(CWD);
    expect(entry?.enabled).toBe(true);

    const res = await GET(getReq(CWD));
    expect(await res.json()).toMatchObject({
      enabled: true,
      token: entry?.token,
    });
  });
});

describe("POST /api/open-api-credential", () => {
  it("enable generates a token that resolves to the cwd", async () => {
    const res = await POST(postReq(CWD, "enable"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; token: string };
    expect(body.enabled).toBe(true);
    expect(body.token).toMatch(/^owk_/);
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${body.token}` },
      }),
    )).toBe(CWD);
  });

  it("re-enabling a disabled entry keeps its token", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    await POST(postReq(CWD, "disable"));
    const again = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    expect(again.token).toBe(first.token);
    expect(again.enabled).toBe(true);
  });

  it("reset issues a new token and retires the old one", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    const second = (await (await POST(postReq(CWD, "reset"))).json()) as { enabled: boolean; token: string };
    expect(second.token).not.toBe(first.token);
    expect(second.enabled).toBe(true);
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${first.token}` },
      }),
    )).toBeNull();
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${second.token}` },
      }),
    )).toBe(CWD);
  });

  it("disable keeps the entry but stops it resolving", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    const res = await POST(postReq(CWD, "disable"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; token: string | null };
    expect(body.enabled).toBe(false);
    expect(body.token).toBeNull();
    expect(resolveBearerCwd(
      new NextRequest("http://localhost:30143/api/open/status", {
        headers: { authorization: `Bearer ${first.token}` },
      }),
    )).toBeNull();
    expect(readOpenApiEntry(CWD)?.token).toBe(first.token);
  });

  function configReq(cwd: string, config: unknown): NextRequest {
    return new NextRequest("http://localhost:30143/api/open-api-credential", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cwd, action: "saveConfig", config }),
    });
  }

  function writeMapping(cwd: string, sessionId: string): void {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, "open-api-sessions.json"),
      JSON.stringify({ [cwd]: { sessionId, sessionFile: "" } }),
      "utf8",
    );
  }

  describe("saveConfig", () => {
    it("GET reports the default execution config for a cwd without one", async () => {
      const res = await GET(getReq(CWD));
      expect(await res.json()).toMatchObject({
        executionConfig: { model: null, toolNames: null, permissionMode: "full_access", thinkingLevel: null },
      });
    });

    it("saves a valid config and echoes it back", async () => {
      const res = await POST(configReq(CWD, {
        model: { provider: "openai", modelId: "gpt-5" },
        toolNames: ["read", "edit"],
        permissionMode: "auto_deny",
        thinkingLevel: "high",
      }));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        executionConfig: {
          model: { provider: "openai", modelId: "gpt-5" },
          toolNames: ["read", "edit"],
          permissionMode: "auto_deny",
          thinkingLevel: "high",
        },
      });
      expect((await GET(getReq(CWD))).status).toBe(200);
      expect(await (await GET(getReq(CWD))).json()).toMatchObject({
        executionConfig: { permissionMode: "auto_deny", thinkingLevel: "high" },
      });
    });

    it("400s on an illegal value without saving", async () => {
      const res = await POST(configReq(CWD, { permissionMode: "confirm" }));
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toContain("permissionMode");
    });

    it("terminates the open api session when the config changes", async () => {
      const destroy = vi.fn();
      mocks.getRpcSession.mockReturnValue({ isAlive: () => true, destroy, isRunning: () => false });
      writeMapping(CWD, "session-1");

      await POST(configReq(CWD, { permissionMode: "auto_deny" }));

      expect(destroy).toHaveBeenCalledTimes(1);
    });

    it("does not terminate the session when the saved config is unchanged", async () => {
      await POST(configReq(CWD, { permissionMode: "auto_deny" }));
      const destroy = vi.fn();
      mocks.getRpcSession.mockReturnValue({ isAlive: () => true, destroy, isRunning: () => false, inner: {}, snapshotPendingGates: () => [], getContextUsage: () => undefined });
      writeMapping(CWD, "session-1");

      await POST(configReq(CWD, { permissionMode: "auto_deny" }));

      expect(destroy).not.toHaveBeenCalled();
    });
  });

  describe("session", () => {
    function writeMapping(cwd: string, sessionId: string): void {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(
        join(dataDir, "open-api-sessions.json"),
        JSON.stringify({ [cwd]: { sessionId, sessionFile: "" } }),
        "utf8",
      );
    }

    function liveWrapper(overrides: Partial<{ isRunning: boolean; phase: string }> = {}) {
      const { isRunning = true, phase = "streaming" } = overrides;
      return {
        isAlive: () => true,
        destroy: vi.fn(),
        isRunning: () => isRunning,
        snapshotPendingGates: () => (phase === "permission_gate" ? [{}] : []),
        inner: { isCompacting: phase === "compacting", agent: { state: { messages: [] } } },
        getContextUsage: () => undefined,
        send: vi.fn(),
      };
    }

    it("reports the live session with its phase", async () => {
      writeMapping(CWD, "session-1");
      mocks.getRpcSession.mockReturnValue(liveWrapper());

      const res = await GET(getReq(CWD));
      expect(await res.json()).toMatchObject({ session: { running: true, phase: "streaming" } });
    });

    it("reports no session when the rpc session is gone", async () => {
      writeMapping(CWD, "session-1");
      mocks.getRpcSession.mockReturnValue({ isAlive: () => false, destroy: vi.fn() });

      const res = await GET(getReq(CWD));
      expect(await res.json()).toMatchObject({ session: null });
    });

    it("resetSession destroys the live session and clears the mapping", async () => {
      const destroy = vi.fn();
      writeMapping(CWD, "session-1");
      mocks.getRpcSession.mockReturnValue({ isAlive: () => true, destroy });

      const res = await POST(postReq(CWD, "resetSession"));
      expect(res.status).toBe(200);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(await res.json()).toMatchObject({ session: null });
      expect(JSON.parse(readFileSync(join(dataDir, "open-api-sessions.json"), "utf8"))).toEqual({});
    });

    it("resetSession on a project without a session still succeeds", async () => {
      const res = await POST(postReq(CWD, "resetSession"));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ session: null });
    });
  });

  it("400s on an unknown action", async () => {
    expect((await POST(postReq(CWD, "explode"))).status).toBe(400);
  });

  it("400s on a malformed body", async () => {
    const req = new NextRequest("http://localhost:30143/api/open-api-credential", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json",
    });
    expect((await POST(req)).status).toBe(400);
  });
});
