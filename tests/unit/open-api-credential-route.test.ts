import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startRpcSession: vi.fn(),
}));

vi.mock("@/lib/server/session-registry", () => ({
  getRpcSession: mocks.getRpcSession,
  startRpcSession: mocks.startRpcSession,
}));

import { GET, POST } from "@/app/api/open-api-credential/route";
import { readOpenApiEntry, resolveBearerCwd, resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { DEFAULT_CWD_TOOL_NAMES } from "@/lib/shared/tool-selection";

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

  it("keeps an API-disabled entry in the listing with its execution config", async () => {
    await POST(postReq(CWD, "enable"));
    await POST(postReq(CWD, "disable"));

    const res = await GET(getReq(null));
    const body = (await res.json()) as {
      entries: { cwd: string; enabled: boolean; api: unknown; executionConfig: unknown }[];
    };
    expect(body.entries).toEqual([
      expect.objectContaining({
        cwd: CWD,
        enabled: true,
        api: expect.objectContaining({ enabled: false }),
        executionConfig: {
          model: null,
          toolNames: null,
          sandboxPolicy: { mode: "full-access", approval: "never" },
          thinkingLevel: null,
        },
      }),
    ]);
  });

  it("reports disabled with no token for an unknown cwd", async () => {
    const res = await GET(getReq(CWD));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      enabled: false,
      token: null,
      session: null,
      executionConfig: {
        model: null,
        toolNames: null,
        sandboxPolicy: { mode: "full-access", approval: "never" },
        thinkingLevel: null,
      },
      api: {
        enabled: false,
        executionConfig: {
          model: null,
          toolNames: null,
          sandboxPolicy: { mode: "full-access", approval: "never" },
          thinkingLevel: null,
        },
      },
      h5: {
        enabled: false,
        slug: null,
        allowedModels: null,
        toolNames: [...DEFAULT_CWD_TOOL_NAMES],
        sandboxPolicy: { mode: "workspace-write", approval: "ask" },
        thinkingLevel: null,
      },
      activeH5Sessions: 0,
    });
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
    expect(
      resolveBearerCwd(
        new NextRequest("http://localhost:30143/api/open/status", {
          headers: { authorization: `Bearer ${body.token}` },
        }),
      ),
    ).toBe(CWD);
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
    expect(
      resolveBearerCwd(
        new NextRequest("http://localhost:30143/api/open/status", {
          headers: { authorization: `Bearer ${first.token}` },
        }),
      ),
    ).toBeNull();
    expect(
      resolveBearerCwd(
        new NextRequest("http://localhost:30143/api/open/status", {
          headers: { authorization: `Bearer ${second.token}` },
        }),
      ),
    ).toBe(CWD);
  });

  it("disable closes only the API channel of an open gate", async () => {
    const first = (await (await POST(postReq(CWD, "enable"))).json()) as { enabled: boolean; token: string };
    const res = await POST(postReq(CWD, "disable"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; token: string | null; api: { enabled: boolean } };
    expect(body.enabled).toBe(true);
    expect(body.api.enabled).toBe(false);
    expect(body.token).toBeNull();
    expect(
      resolveBearerCwd(
        new NextRequest("http://localhost:30143/api/open/status", {
          headers: { authorization: `Bearer ${first.token}` },
        }),
      ),
    ).toBeNull();
    expect(readOpenApiEntry(CWD)?.token).toBe(first.token);
  });

  describe("total gate", () => {
    async function openBothChannels(): Promise<{ token: string; slug: string }> {
      const api = (await (await POST(postReq(CWD, "enable"))).json()) as { token: string };
      const h5 = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      return { token: api.token, slug: h5.h5.slug };
    }

    it("disableAll closes the gate for the API and the H5 link", async () => {
      const opened = await openBothChannels();

      const res = await POST(postReq(CWD, "disableAll"));
      const body = (await res.json()) as {
        enabled: boolean;
        token: string | null;
        api: { enabled: boolean };
        h5: { enabled: boolean };
      };

      expect(res.status).toBe(200);
      expect(body.enabled).toBe(false);
      expect(body.api.enabled).toBe(true);
      expect(body.h5.enabled).toBe(true);
      expect(body.token).toBeNull();
      expect(
        resolveBearerCwd(
          new NextRequest("http://localhost:30143/api/open/status", {
            headers: { authorization: `Bearer ${opened.token}` },
          }),
        ),
      ).toBeNull();
      expect(resolveH5ChannelBySlug(opened.slug)).toBeNull();
    });

    it("enableAll reopens the gate and keeps the channel switches", async () => {
      const opened = await openBothChannels();
      await POST(postReq(CWD, "disable"));
      await POST(postReq(CWD, "disableH5"));
      await POST(postReq(CWD, "disableAll"));

      const res = await POST(postReq(CWD, "enableAll"));
      const body = (await res.json()) as {
        enabled: boolean;
        token: string | null;
        api: { enabled: boolean };
        h5: { enabled: boolean; slug: string };
      };

      expect(body.enabled).toBe(true);
      expect(body.api.enabled).toBe(false);
      expect(body.h5.enabled).toBe(false);
      expect(body.h5.slug).toBe(opened.slug);
      expect(body.token).toBeNull();
      expect(
        resolveBearerCwd(
          new NextRequest("http://localhost:30143/api/open/status", {
            headers: { authorization: `Bearer ${opened.token}` },
          }),
        ),
      ).toBeNull();
    });

    it("restores both channels once the gate and the switches are open again", async () => {
      const opened = await openBothChannels();
      await POST(postReq(CWD, "disableAll"));
      await POST(postReq(CWD, "enableAll"));

      expect(
        resolveBearerCwd(
          new NextRequest("http://localhost:30143/api/open/status", {
            headers: { authorization: `Bearer ${opened.token}` },
          }),
        ),
      ).toBe(CWD);
      expect(resolveH5ChannelBySlug(opened.slug)?.cwd).toBe(CWD);
    });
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
        executionConfig: {
          model: null,
          toolNames: null,
          sandboxPolicy: { mode: "full-access", approval: "never" },
          thinkingLevel: null,
        },
      });
    });

    it("saves a valid config and echoes it back", async () => {
      const res = await POST(
        configReq(CWD, {
          model: { provider: "openai", modelId: "gpt-5" },
          toolNames: ["read", "edit"],
          sandboxPolicy: { mode: "read-only", approval: "ask" },
          thinkingLevel: "high",
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        executionConfig: {
          model: { provider: "openai", modelId: "gpt-5" },
          toolNames: ["read", "edit"],
          sandboxPolicy: { mode: "read-only", approval: "ask" },
          thinkingLevel: "high",
        },
      });
      expect((await GET(getReq(CWD))).status).toBe(200);
      expect(await (await GET(getReq(CWD))).json()).toMatchObject({
        executionConfig: {
          sandboxPolicy: { mode: "read-only", approval: "ask" },
          thinkingLevel: "high",
        },
      });
    });

    it("reads a legacy permissionMode value as the policy it stood for", async () => {
      const res = await POST(configReq(CWD, { permissionMode: "auto_deny" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        executionConfig: { sandboxPolicy: { mode: "workspace-write", approval: "ask" } },
      });
    });

    it("400s on an illegal value without saving", async () => {
      const res = await POST(configReq(CWD, { sandboxPolicy: { mode: "yolo", approval: "ask" } }));
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toContain("sandboxPolicy");
    });

    it("terminates the open api session when the config changes", async () => {
      const destroy = vi.fn();
      mocks.getRpcSession.mockReturnValue({ isAlive: () => true, destroy, isRunning: () => false });
      writeMapping(CWD, "session-1");

      await POST(configReq(CWD, { sandboxPolicy: { mode: "read-only", approval: "ask" } }));

      expect(destroy).toHaveBeenCalledTimes(1);
    });

    it("does not terminate the session when the saved config is unchanged", async () => {
      await POST(configReq(CWD, { sandboxPolicy: { mode: "read-only", approval: "ask" } }));
      const destroy = vi.fn();
      mocks.getRpcSession.mockReturnValue({
        isAlive: () => true,
        destroy,
        isRunning: () => false,
        isCompacting: () => false,
        lastAssistantMessage: () => null,
        snapshotPendingGates: () => [],
        getContextUsage: () => undefined,
      });
      writeMapping(CWD, "session-1");

      await POST(configReq(CWD, { sandboxPolicy: { mode: "read-only", approval: "ask" } }));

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
        isCompacting: () => phase === "compacting",
        lastAssistantMessage: () => null,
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

  describe("H5 channel", () => {
    function actionReq(cwd: string, action: string, config?: unknown): NextRequest {
      return new NextRequest("http://localhost:30143/api/open-api-credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cwd, action, config }),
      });
    }

    function readTokenStore(): Record<string, unknown> {
      return JSON.parse(readFileSync(join(dataDir, "open-api-tokens.json"), "utf8")) as Record<string, unknown>;
    }

    function writeLegacyEntry(entry: unknown): void {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(join(dataDir, "open-api-tokens.json"), JSON.stringify({ [CWD]: entry }), "utf8");
    }

    function writeH5Mapping(slug: string): void {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(
        join(dataDir, "open-management-h5-sessions.json"),
        JSON.stringify({
          [slug]: { instance: { sessionId: "session-1", sessionFile: "", lastActiveAt: 1 } },
        }),
        "utf8",
      );
    }

    function readH5Mapping(): Record<string, unknown> {
      return JSON.parse(readFileSync(join(dataDir, "open-management-h5-sessions.json"), "utf8")) as Record<
        string,
        unknown
      >;
    }

    it("enableH5 opens the gate and mints a slug without opening the API channel", async () => {
      const res = await POST(postReq(CWD, "enableH5"));
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        enabled: boolean;
        token: string | null;
        api: { enabled: boolean };
        h5: { enabled: boolean; slug: string | null };
      };

      expect(body.enabled).toBe(true);
      expect(body.api.enabled).toBe(false);
      expect(body.token).toBeNull();
      expect(body.h5.enabled).toBe(true);
      expect(body.h5.slug).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    });

    it("keeps the slug when H5 is enabled twice", async () => {
      const first = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      const again = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };

      expect(again.h5.slug).toBe(first.h5.slug);
    });

    it("disableH5 keeps the slug and leaves the gate open", async () => {
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as {
        enabled: boolean;
        h5: { enabled: boolean; slug: string };
      };

      const res = await POST(postReq(CWD, "disableH5"));
      const body = (await res.json()) as { enabled: boolean; h5: { enabled: boolean; slug: string } };

      expect(body.enabled).toBe(true);
      expect(body.h5.enabled).toBe(false);
      expect(body.h5.slug).toBe(enabled.h5.slug);
    });

    it("resetH5Slug swaps the slug and keeps the API token", async () => {
      await POST(postReq(CWD, "enable"));
      const before = (await (await POST(postReq(CWD, "enableH5"))).json()) as {
        token: string;
        h5: { slug: string };
      };

      const after = (await (await POST(postReq(CWD, "resetH5Slug"))).json()) as {
        token: string;
        h5: { slug: string; enabled: boolean };
      };

      expect(after.h5.slug).not.toBe(before.h5.slug);
      expect(after.h5.enabled).toBe(true);
      expect(after.token).toBe(before.token);
    });

    it("resetting the API token keeps the H5 slug", async () => {
      await POST(postReq(CWD, "enable"));
      const before = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };

      const after = (await (await POST(postReq(CWD, "reset"))).json()) as { h5: { slug: string } };

      expect(after.h5.slug).toBe(before.h5.slug);
    });

    it("disabling the API channel leaves the gate open and the H5 slug intact", async () => {
      await POST(postReq(CWD, "enable"));
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };

      const res = await POST(postReq(CWD, "disable"));
      const body = (await res.json()) as {
        enabled: boolean;
        token: string | null;
        api: { enabled: boolean };
        h5: { slug: string };
      };

      expect(body.enabled).toBe(true);
      expect(body.api.enabled).toBe(false);
      expect(body.token).toBeNull();
      expect(body.h5.slug).toBe(enabled.h5.slug);
    });

    it("saves a valid H5 config and echoes it back", async () => {
      await POST(postReq(CWD, "enableH5"));
      const res = await POST(
        actionReq(CWD, "saveH5Config", {
          allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
          toolNames: ["read", "bash"],
          sandboxPolicy: { mode: "full-access", approval: "never" },
          thinkingLevel: "high",
        }),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        h5: {
          enabled: true,
          allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
          toolNames: ["read", "bash"],
          sandboxPolicy: { mode: "full-access", approval: "never" },
          thinkingLevel: "high",
        },
      });
    });

    it("400s on an empty model whitelist", async () => {
      const res = await POST(actionReq(CWD, "saveH5Config", { allowedModels: [], toolNames: ["read"] }));

      expect(res.status).toBe(400);
      expect(((await res.json()) as { error?: string }).error).toContain("allowedModels");
    });

    it("400s on an empty tool set", async () => {
      const res = await POST(actionReq(CWD, "saveH5Config", { toolNames: [] }));

      expect(res.status).toBe(400);
      expect(((await res.json()) as { error?: string }).error).toContain("toolNames");
    });

    it("400s when the tool set is null or missing", async () => {
      const nullTools = await POST(actionReq(CWD, "saveH5Config", { toolNames: null }));
      const missingTools = await POST(
        actionReq(CWD, "saveH5Config", {
          sandboxPolicy: { mode: "workspace-write", approval: "ask" },
        }),
      );

      expect(nullTools.status).toBe(400);
      expect(((await nullTools.json()) as { error?: string }).error).toContain("toolNames");
      expect(missingTools.status).toBe(400);
      expect(((await missingTools.json()) as { error?: string }).error).toContain("toolNames");
    });

    it("400s on a policy that is not a sandbox mode plus an approval", async () => {
      const res = await POST(
        actionReq(CWD, "saveH5Config", {
          toolNames: ["read"],
          sandboxPolicy: { mode: "workspace-write" },
        }),
      );

      expect(res.status).toBe(400);
      expect(((await res.json()) as { error?: string }).error).toContain("sandboxPolicy");
    });

    it("clears the H5 session mapping when the saved config changes", async () => {
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      writeH5Mapping(enabled.h5.slug);

      await POST(
        actionReq(CWD, "saveH5Config", {
          toolNames: ["read"],
          sandboxPolicy: { mode: "read-only", approval: "ask" },
        }),
      );

      expect(readH5Mapping()).toEqual({});
    });

    it("keeps the H5 session mapping when the saved config is unchanged", async () => {
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      writeH5Mapping(enabled.h5.slug);

      await POST(actionReq(CWD, "saveH5Config", { toolNames: [...DEFAULT_CWD_TOOL_NAMES] }));

      expect(Object.keys(readH5Mapping())).toEqual([enabled.h5.slug]);
    });

    it("disconnectH5Sessions clears the mapping", async () => {
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      writeH5Mapping(enabled.h5.slug);

      const res = await POST(postReq(CWD, "disconnectH5Sessions"));

      expect(res.status).toBe(200);
      expect(readH5Mapping()).toEqual({});
    });

    it("counts the page instances connected to the entry's slug", async () => {
      const enabled = (await (await POST(postReq(CWD, "enableH5"))).json()) as { h5: { slug: string } };
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(
        join(dataDir, "open-management-h5-instances.json"),
        JSON.stringify({ [enabled.h5.slug]: { instance: Date.now() } }),
        "utf8",
      );

      const res = await GET(getReq(CWD));

      expect(await res.json()).toMatchObject({ activeH5Sessions: 1 });
    });

    it("reads a legacy entry as the gate plus an enabled API channel", async () => {
      writeLegacyEntry({
        token: "owk_legacy",
        enabled: true,
        executionConfig: {
          model: null,
          toolNames: null,
          permissionMode: "full_access",
          thinkingLevel: null,
        },
      });

      const body = (await (await GET(getReq(CWD))).json()) as {
        enabled: boolean;
        token: string;
        executionConfig: unknown;
        api: { enabled: boolean; executionConfig: unknown };
        h5: { enabled: boolean; slug: string | null };
      };

      expect(body.enabled).toBe(true);
      expect(body.token).toBe("owk_legacy");
      expect(body.api.enabled).toBe(true);
      expect(body.api.executionConfig).toEqual({
        model: null,
        toolNames: null,
        sandboxPolicy: { mode: "full-access", approval: "never" },
        thinkingLevel: null,
      });
      expect(body.executionConfig).toEqual(body.api.executionConfig);
      expect(body.h5.enabled).toBe(false);
      expect(body.h5.slug).toBeNull();
      expect(
        resolveBearerCwd(
          new NextRequest("http://localhost:30143/api/open/status", {
            headers: { authorization: "Bearer owk_legacy" },
          }),
        ),
      ).toBe(CWD);
    });

    it("lists a legacy entry with the total gate and both channels", async () => {
      writeLegacyEntry({ token: "owk_legacy", enabled: true });

      const res = await GET(getReq(null));
      const body = (await res.json()) as {
        entries: { cwd: string; enabled: boolean; api: { enabled: boolean }; h5: { enabled: boolean } }[];
      };

      expect(body.entries).toEqual([
        expect.objectContaining({
          cwd: CWD,
          enabled: true,
          api: expect.objectContaining({ enabled: true }),
          h5: expect.objectContaining({ enabled: false }),
        }),
      ]);
    });

    it("writes the normalized shape on the first mutation of a legacy entry", async () => {
      writeLegacyEntry({ token: "owk_legacy", enabled: true });

      await POST(
        actionReq(CWD, "saveH5Config", {
          toolNames: ["read"],
          sandboxPolicy: { mode: "full-access", approval: "never" },
        }),
      );

      expect(readTokenStore()[CWD]).toMatchObject({
        enabled: true,
        token: "owk_legacy",
        api: { enabled: true },
        h5: { enabled: false, sandboxPolicy: { mode: "full-access", approval: "never" } },
      });
    });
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
