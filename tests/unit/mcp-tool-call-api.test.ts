import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { acquireLock, api, expectOk, uniqueId, type Json } from "./helpers";

const MCP_FILE = join(homedir(), ".pi-work-dev", "mcp.json");
const MCP_LOCK = join(tmpdir(), "pi-work-mcp-api-test.lock");
let releaseMcpLock: (() => void) | null = null;
const FIXTURE_SCRIPT = fileURLToPath(new URL("./helpers/stdio-mcp-fixture.mjs", import.meta.url));

interface ConnectionBody {
  id?: string;
  connected?: boolean;
  error?: string | null;
  toolCount?: number | null;
}

interface ToolBody {
  name?: string;
  description?: string;
  inputSchema?: Json;
}

function storedServers(): Json[] {
  if (!existsSync(MCP_FILE)) return [];
  const parsed = JSON.parse(readFileSync(MCP_FILE, "utf8")) as Json;
  return (parsed.servers as Json[]) ?? [];
}

async function createServerEntry(input: Json): Promise<string> {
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

async function createConnected(input: Json): Promise<string> {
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

function stdioInput(): Json {
  return {
    name: uniqueId("stdio"),
    type: "local",
    command: process.execPath,
    args: [FIXTURE_SCRIPT],
    env: {},
    cwd: null,
  };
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
  fixtureUrl = `http://127.0.0.1:${(fixture.address() as AddressInfo).port}/mcp`;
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

interface CallOutcome {
  status: number;
  body: Json;
}

async function callTool(id: string, name: string, args: Json | string[] | string): Promise<CallOutcome> {
  const response = await api(`/api/mcp/servers/${id}/tools/call`, {
    method: "POST",
    body: JSON.stringify({ name, args }),
  });
  return { status: response.status, body: response.body };
}

function resultText(outcome: CallOutcome): string {
  const content = (outcome.body.result as { content?: { type: string; text?: string }[] })?.content;
  return content?.map((block) => block.text ?? "").join("\n") ?? "";
}

describe("mcp tool call api", () => {
  it("runs a local stdio tool end to end: connect, pick tool, call, read result", async () => {
    const id = await createConnected(stdioInput());

    const tools = await api(`/api/mcp/servers/${id}/tools`);
    expectOk(tools.status, tools.body);
    const bodies = tools.body.tools as ToolBody[];
    expect(bodies.map((tool) => tool.name).sort()).toEqual(["echo", "ping"]);
    const echoSchema = bodies.find((tool) => tool.name === "echo")?.inputSchema as
      { properties?: { message?: { type?: string } } } | undefined;
    expect(echoSchema?.properties?.message?.type).toBe("string");

    const run = await callTool(id, "echo", { message: "hello fixture" });
    expect(run.status).toBe(200);
    expect(resultText(run)).toBe("hello fixture");

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(true);
    expect(storedServers().some((s) => s.id === id)).toBe(true);
  });

  it("runs a local tool with an empty schema and no args", async () => {
    const id = await createConnected(stdioInput());

    const run = await callTool(id, "ping", {});
    expect(run.status).toBe(200);
    expect(resultText(run)).toBe("pong");
  });

  it("reports the tool count for connected servers and clears it on disconnect", async () => {
    const id = await createConnected(stdioInput());

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(true);
    expect(entry?.toolCount).toBe(2);

    await api(`/api/mcp/servers/${id}/disconnect`, { method: "POST" });
    const after = await api("/api/mcp/connections");
    const afterEntry = (after.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(afterEntry?.connected).toBe(false);
    expect(afterEntry?.toolCount).toBeNull();
  });

  it("rejects non-object tool arguments as an error instead of calling the tool", async () => {
    const id = await createConnected(stdioInput());

    const withArray = await callTool(id, "echo", ["hello"]);
    expect(withArray.status).toBeGreaterThanOrEqual(400);
    expect(typeof withArray.body.error).toBe("string");

    const withScalar = await callTool(id, "echo", "hello");
    expect(withScalar.status).toBeGreaterThanOrEqual(400);
    expect(typeof withScalar.body.error).toBe("string");
  });

  it("surfaces a tool failure as an error and still allows a later run", async () => {
    const id = await createConnected(stdioInput());

    const failed = await callTool(id, "echo", {});
    expect(failed.status).toBe(502);
    expect(typeof failed.body.error).toBe("string");

    const recovered = await callTool(id, "echo", { message: "again" });
    expect(recovered.status).toBe(200);
    expect(resultText(recovered)).toBe("again");
  });

  it("rejects an invalid JSON body without touching the connection", async () => {
    const id = await createConnected(stdioInput());

    const response = await api(`/api/mcp/servers/${id}/tools/call`, {
      method: "POST",
      body: "{not json",
    });
    expect(response.status).toBe(400);

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(true);
  });

  it("keeps an idle-prone stdio connection alive while tools are being called", async () => {
    const id = await createConnected(stdioInput());

    for (let round = 0; round < 4; round += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const run = await callTool(id, "ping", {});
      expect(run.status).toBe(200);
    }

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(true);
  });

  it("runs a remote streamable http tool", async () => {
    const id = await createConnected({
      name: uniqueId("srv"),
      type: "remote",
      url: fixtureUrl,
    });

    const tools = await api(`/api/mcp/servers/${id}/tools`);
    expectOk(tools.status, tools.body);
    expect((tools.body.tools as ToolBody[]).map((t) => t.name).sort()).toEqual(["echo"]);

    const run = await callTool(id, "echo", { message: "remote hello" });
    expect(run.status).toBe(200);
    expect(resultText(run)).toBe("remote hello");
  });

  it("clears tools and rejects calls after disconnect", async () => {
    const id = await createConnected(stdioInput());

    const disconnected = await api(`/api/mcp/servers/${id}/disconnect`, {
      method: "POST",
    });
    expectOk(disconnected.status, disconnected.body);

    const tools = await api(`/api/mcp/servers/${id}/tools`);
    expect(tools.status).toBe(409);

    const call = await callTool(id, "echo", { message: "after disconnect" });
    expect(call.status).toBe(409);

    const connections = await api("/api/mcp/connections");
    const entry = (connections.body.connections as ConnectionBody[]).find((c) => c.id === id);
    expect(entry?.connected).toBe(false);
    expect(entry?.error).toBeNull();
  });
});
