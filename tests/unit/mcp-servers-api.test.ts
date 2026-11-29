import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { api, expectOk, uniqueId, type Json } from "./helpers";

const MCP_FILE = join(homedir(), ".pi-work-dev", "mcp.json");

interface ServerBody {
  id?: string;
  name?: string;
  type?: string;
  url?: string;
  bearerToken?: string | null;
  headers?: Record<string, string>;
}

function storedServers(): Json[] {
  if (!existsSync(MCP_FILE)) return [];
  const parsed = JSON.parse(readFileSync(MCP_FILE, "utf8")) as Json;
  return (parsed.servers as Json[]) ?? [];
}

async function createServer(
  fields: Json,
): Promise<{ status: number; body: Json }> {
  return api("/api/mcp/servers", {
    method: "POST",
    body: JSON.stringify(fields),
  });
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

beforeEach(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
});

afterAll(() => {
  if (existsSync(MCP_FILE)) unlinkSync(MCP_FILE);
});

describe("mcp servers api", () => {
  it("creates a remote server, persists it, and lists it back", async () => {
    const name = uniqueId("srv");
    const created = await createServer({
      name,
      type: "remote",
      url: "https://mcp.example.com/mcp",
      bearerToken: "tok-1",
      headers: { "X-Trace": "t1" },
    });
    expectOk(created.status, created.body);
    const server = created.body.server as ServerBody;
    expect(server.name).toBe(name);
    expect(server.type).toBe("remote");
    expect(server.url).toBe("https://mcp.example.com/mcp");
    expect(server.bearerToken).toBe("tok-1");
    expect(server.headers).toEqual({ "X-Trace": "t1" });

    const list = await api("/api/mcp/servers");
    expectOk(list.status, list.body);
    expect(
      (list.body.servers as ServerBody[]).some((s) => s.id === server.id),
    ).toBe(true);

    const persisted = storedServers().find((s) => s.name === name);
    expect(persisted).toBeDefined();
    expect((persisted as ServerBody).url).toBe("https://mcp.example.com/mcp");
    expect((persisted as ServerBody).bearerToken).toBe("tok-1");
  });

  it("rejects a server without a valid url", async () => {
    const created = await createServer({
      name: uniqueId("bad"),
      type: "remote",
      url: "nope",
    });
    expect(created.status).toBe(400);
    expect(created.body.error).toBeDefined();
  });

  it("edits a server and persists the change", async () => {
    await withFileRaceRetry(async () => {
      const name = uniqueId("edit");
      const created = await createServer({
        name,
        type: "remote",
        url: "https://a.example.com",
      });
      expectOk(created.status, created.body);
      const id = (created.body.server as ServerBody).id as string;

      const updated = await api(`/api/mcp/servers/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          name,
          type: "remote",
          url: "https://b.example.com",
          bearerToken: "t2",
        }),
      });
      expectOk(updated.status, updated.body);
      expect((updated.body.server as ServerBody).url).toBe(
        "https://b.example.com",
      );

      const persisted = storedServers().find((s) => s.id === id) as
        ServerBody | undefined;
      expect(persisted?.url).toBe("https://b.example.com");
      expect(persisted?.bearerToken).toBe("t2");
    });
  });

  it("returns 404 when editing an unknown server", async () => {
    const res = await api("/api/mcp/servers/does-not-exist", {
      method: "PUT",
      body: JSON.stringify({
        name: "x",
        type: "remote",
        url: "https://x.example.com",
      }),
    });
    expect(res.status).toBe(404);
  });

  it("deletes a server and removes it from the file", async () => {
    await withFileRaceRetry(async () => {
      const name = uniqueId("del");
      const created = await createServer({
        name,
        type: "remote",
        url: "https://d.example.com",
      });
      expectOk(created.status, created.body);
      const id = (created.body.server as ServerBody).id as string;

      const removed = await api(`/api/mcp/servers/${id}`, { method: "DELETE" });
      expectOk(removed.status, removed.body);

      const list = await api("/api/mcp/servers");
      expect((list.body.servers as ServerBody[]).some((s) => s.id === id)).toBe(
        false,
      );
      expect(storedServers().some((s) => s.id === id)).toBe(false);
    });
  });
});
