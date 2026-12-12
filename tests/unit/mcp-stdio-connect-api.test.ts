import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireLock, api, expectOk, uniqueId, type Json } from "./helpers";

const MCP_FILE = join(homedir(), ".pi-work-dev", "mcp.json");
const MCP_LOCK = join(tmpdir(), "pi-work-mcp-api-test.lock");
let releaseMcpLock: (() => void) | null = null;
const FIXTURE_SCRIPT = fileURLToPath(new URL("./helpers/stdio-mcp-fixture.mjs", import.meta.url));

interface ConnectionBody {
  id?: string;
  connected?: boolean;
  error?: string | null;
}

interface ToolBody {
  name?: string;
  description?: string;
}

function storedServers(): Json[] {
  if (!existsSync(MCP_FILE)) return [];
  const parsed = JSON.parse(readFileSync(MCP_FILE, "utf8")) as Json;
  return (parsed.servers as Json[]) ?? [];
}

interface LocalServerInput {
  name: string;
  type: "local";
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string | null;
}

async function createServerEntry(input: LocalServerInput): Promise<string> {
  const created = await api("/api/mcp/servers", {
    method: "POST",
    body: JSON.stringify(input),
  });
  expectOk(created.status, created.body);
  return (created.body.server as { id: string }).id;
}

async function connectWithRetry(id: string): Promise<{ status: number; body: Json }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const connected = await api(`/api/mcp/servers/${id}/connect`, {
      method: "POST",
    });
    if (connected.status !== 404) return connected;
  }
  throw new Error("server entry kept disappearing from mcp.json");
}

async function createConnected(input: LocalServerInput): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = await createServerEntry(input);
    const connected = await connectWithRetry(id);
    if (connected.status !== 404) {
      expectOk(connected.status, connected.body);
      return id;
    }
  }
  throw new Error("server entry kept disappearing from mcp.json");
}

async function waitForDisconnect(id: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    if (entry?.connected === false) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`connection ${id} never went idle-disconnected`);
}

function fixtureInput(extraEnv: Record<string, string> = {}): LocalServerInput {
  return {
    name: uniqueId("stdio"),
    type: "local",
    command: process.execPath,
    args: [FIXTURE_SCRIPT],
    env: extraEnv,
    cwd: null,
  };
}

beforeAll(async () => {
  releaseMcpLock = await acquireLock(MCP_LOCK);
  await api("/api/mcp/servers/mcp-stdio-warmup/tools");
});

beforeEach(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
});

afterAll(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
  releaseMcpLock?.();
  releaseMcpLock = null;
});

describe("mcp stdio connect api", () => {
  it("connects to a local stdio server and lists its tools", async () => {
    const id = await createConnected(fixtureInput());

    const tools = await api(`/api/mcp/servers/${id}/tools`);
    expectOk(tools.status, tools.body);
    const bodies = tools.body.tools as ToolBody[];
    expect(bodies.map((t) => t.name).sort()).toEqual(["echo", "ping"]);
    expect(bodies.find((t) => t.name === "echo")?.description).toBe("Echo back the given message");

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(true);
    expect(storedServers().some((s) => s.id === id)).toBe(true);
  });

  it("reports a connection error in place for a missing command", async () => {
    const id = await createServerEntry({
      name: uniqueId("stdio"),
      type: "local",
      command: "pi-work-no-such-command-xyz",
      args: [],
      env: {},
      cwd: null,
    });

    const failed = await connectWithRetry(id);
    expect(failed.status).toBe(502);
    expect(typeof failed.body.error).toBe("string");

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeTruthy();
  });

  it("reports a connection error when the process exits immediately", async () => {
    const id = await createServerEntry({
      name: uniqueId("stdio"),
      type: "local",
      command: "/bin/false",
      args: [],
      env: {},
      cwd: null,
    });

    const failed = await connectWithRetry(id);
    expect(failed.status).toBe(502);
    expect(typeof failed.body.error).toBe("string");

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeTruthy();
  });

  it("disconnects an idle stdio connection and reaps the child process", async () => {
    const markerDir = mkdtempSync(join(tmpdir(), "pi-work-stdio-test-"));
    const marker = join(markerDir, "exited");
    try {
      const id = await createConnected(fixtureInput({ FIXTURE_EXIT_MARKER: marker }));

      const tools = await api(`/api/mcp/servers/${id}/tools`);
      expectOk(tools.status, tools.body);

      await waitForDisconnect(id);

      const afterTools = await api(`/api/mcp/servers/${id}/tools`);
      expect(afterTools.status).toBe(409);

      const connections = await api("/api/mcp/connections");
      const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
      expect(entry?.connected).toBe(false);
      expect(entry?.error).toBeNull();

      const deadline = Date.now() + 10_000;
      while (!existsSync(marker) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(existsSync(marker)).toBe(true);
    } finally {
      rmSync(markerDir, { recursive: true, force: true });
    }
  });

  it("disconnects a connected server when it is deleted", async () => {
    const markerDir = mkdtempSync(join(tmpdir(), "pi-work-stdio-test-"));
    const marker = join(markerDir, "exited");
    try {
      const id = await createConnected(fixtureInput({ FIXTURE_EXIT_MARKER: marker }));

      const deleted = await api(`/api/mcp/servers/${id}`, { method: "DELETE" });
      expect(deleted.status).toBe(200);

      const connections = await api("/api/mcp/connections");
      const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
      expect(entry?.connected).toBe(false);

      const deadline = Date.now() + 10_000;
      while (!existsSync(marker) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(existsSync(marker)).toBe(true);
    } finally {
      rmSync(markerDir, { recursive: true, force: true });
    }
  });
});
