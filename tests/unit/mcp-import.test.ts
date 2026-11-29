import { describe, expect, it } from "vitest";
import { importMcpServersJson } from "@/lib/shared/mcp-import";

const CLAUDE_SNIPPET = JSON.stringify({
  mcpServers: {
    "deepwiki": {
      type: "http",
      url: "https://mcp.deepwiki.com/mcp",
      headers: { "X-API-Key": "secret" },
    },
    "plain": { url: "https://example.com/mcp" },
  },
});

describe("importMcpServersJson", () => {
  it("normalizes a Claude mcpServers snippet into remote servers", () => {
    const result = importMcpServersJson(CLAUDE_SNIPPET);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.servers).toEqual([
      {
        name: "deepwiki",
        type: "remote",
        url: "https://mcp.deepwiki.com/mcp",
        bearerToken: null,
        headers: { "X-API-Key": "secret" },
      },
      {
        name: "plain",
        type: "remote",
        url: "https://example.com/mcp",
        bearerToken: null,
        headers: {},
      },
    ]);
  });

  it("rejects text that is not JSON", () => {
    const result = importMcpServersJson("{not json");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/json/i);
  });

  it("rejects JSON without an mcpServers object", () => {
    const result = importMcpServersJson(JSON.stringify({ servers: {} }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/mcpServers/);
  });

  it("rejects an entry without a url", () => {
    const result = importMcpServersJson(
      JSON.stringify({ mcpServers: { broken: { type: "http" } } }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("broken");
    expect(result.error).toMatch(/url/i);
  });

  it("rejects a stdio entry with an understandable message", () => {
    const result = importMcpServersJson(
      JSON.stringify({
        mcpServers: { local: { command: "npx", args: ["-y", "some-server"] } },
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("local");
  });

  it("rejects a deprecated sse entry", () => {
    const result = importMcpServersJson(
      JSON.stringify({ mcpServers: { old: { type: "sse", url: "https://example.com/sse" } } }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects non-string header values", () => {
    const result = importMcpServersJson(
      JSON.stringify({
        mcpServers: {
          weird: { url: "https://example.com", headers: { "X-Num": 3 } },
        },
      }),
    );
    expect(result.ok).toBe(false);
  });
});
