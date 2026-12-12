import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { acquireLock, api, expectOk, uniqueId, type Json } from "./helpers";

const MCP_FILE = join(homedir(), ".pi-work-dev", "mcp.json");
const MCP_LOCK = join(tmpdir(), "pi-work-mcp-api-test.lock");
let releaseMcpLock: (() => void) | null = null;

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

async function createServerEntry(url: string): Promise<string> {
  const created = await api("/api/mcp/servers", {
    method: "POST",
    body: JSON.stringify({ name: uniqueId("srv"), type: "remote", url }),
  });
  expectOk(created.status, created.body);
  return (created.body.server as { id: string }).id;
}

async function createConnected(url: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = await createServerEntry(url);
    const connected = await api(`/api/mcp/servers/${id}/connect`, {
      method: "POST",
    });
    if (connected.status !== 404) {
      expectOk(connected.status, connected.body);
      return id;
    }
  }
  throw new Error("server entry kept disappearing from mcp.json");
}

async function withFileRaceRetry(fn: () => Promise<void>): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await fn();
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("server not found") || attempt === 2) throw error;
    }
  }
}

function mcpFixture(): Promise<Server> {
  const httpServer = createServer(async (req, res) => {
    try {
      const server = new McpServer({ name: "fixture", version: "1.0.0" });
      server.registerTool(
        "echo",
        {
          description: "Echo back the given message",
          inputSchema: { message: z.string() },
        },
        async ({ message }) => ({ content: [{ type: "text", text: message }] }),
      );
      server.registerTool(
        "ping",
        {
          description: "Always replies pong",
          inputSchema: {},
        },
        async () => ({ content: [{ type: "text", text: "pong" }] }),
      );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on("close", () => {
        void server.close();
        void transport.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500).end();
      } else {
        res.end();
      }
    }
  });
  return new Promise((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => resolve(httpServer));
  });
}

let fixture: Server;
let fixtureUrl: string;

beforeAll(async () => {
  releaseMcpLock = await acquireLock(MCP_LOCK);
  fixture = await mcpFixture();
  const addr = fixture.address() as AddressInfo;
  fixtureUrl = `http://127.0.0.1:${addr.port}/mcp`;
});

afterAll(() => {
  fixture.close();
});

beforeEach(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
});

afterAll(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
  releaseMcpLock?.();
  releaseMcpLock = null;
});

describe("mcp connect api", () => {
  it("connects to a remote streamable http server and lists its tools", async () => {
    await withFileRaceRetry(async () => {
      const id = await createConnected(fixtureUrl);

      const tools = await api(`/api/mcp/servers/${id}/tools`);
      expectOk(tools.status, tools.body);
      const names = (tools.body.tools as ToolBody[]).map((t) => t.name).sort();
      expect(names).toEqual(["echo", "ping"]);
      expect((tools.body.tools as ToolBody[]).find((t) => t.name === "echo")?.description).toBe(
        "Echo back the given message",
      );
    });
  });

  it("reports connection status per server with an error for a dead url", async () => {
    const id = await createServerEntry("http://127.0.0.1:9/mcp");

    const failed = await api(`/api/mcp/servers/${id}/connect`, {
      method: "POST",
    });
    expect(failed.status).toBe(502);
    expect(typeof failed.body.error).toBe("string");

    const connections = await api("/api/mcp/connections");
    expectOk(connections.status, connections.body);
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeTruthy();
  });

  it("disconnects and clears the tool list", async () => {
    const id = await createConnected(fixtureUrl);

    const disconnected = await api(`/api/mcp/servers/${id}/disconnect`, {
      method: "POST",
    });
    expectOk(disconnected.status, disconnected.body);

    const tools = await api(`/api/mcp/servers/${id}/tools`);
    expect(tools.status).toBe(409);

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeNull();
  });

  it("disconnects a connected server when its config is saved without reconnecting", async () => {
    const id = await createConnected(fixtureUrl);

    const saved = await api(`/api/mcp/servers/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: "renamed",
        type: "remote",
        url: fixtureUrl,
      }),
    });
    expectOk(saved.status, saved.body);
    expect(storedServers().find((s) => s.id === id)?.name).toBe("renamed");

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeNull();
  });

  it("returns 404 for connect of an unknown server", async () => {
    const res = await api("/api/mcp/servers/nope/connect", { method: "POST" });
    expect(res.status).toBe(404);
  });
});
