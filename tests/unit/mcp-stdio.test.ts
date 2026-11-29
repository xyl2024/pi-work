import { describe, expect, it } from "vitest";
import { importMcpServersJson } from "@/lib/shared/mcp-import";
import { mcpInputFromForm, validateMcpServerInput } from "@/lib/shared/mcp";

const LOCAL_FORM_BASE = {
  serverType: "local",
  name: "files",
  url: "",
  bearerToken: "",
  headersText: "",
  command: "",
  argsText: "",
  envText: "",
  cwd: "",
} as const;

describe("mcpInputFromForm (local)", () => {
  it("parses args and env lines into normalized local input", () => {
    const result = mcpInputFromForm({
      ...LOCAL_FORM_BASE,
      command: "npx",
      argsText: "  -y \n\nsome-mcp-server\n--verbose",
      envText: "API_KEY=abc\nLOG_LEVEL=debug",
      cwd: "/tmp/work",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      name: "files",
      type: "local",
      command: "npx",
      args: ["-y", "some-mcp-server", "--verbose"],
      env: { API_KEY: "abc", LOG_LEVEL: "debug" },
      cwd: "/tmp/work",
    });
  });

  it("normalizes blank cwd to null", () => {
    const result = mcpInputFromForm({ ...LOCAL_FORM_BASE, command: "node", cwd: "   " });
    expect(result.ok).toBe(true);
    if (!result.ok || result.value.type !== "local") return;
    expect(result.value.cwd).toBe(null);
    expect(result.value.args).toEqual([]);
    expect(result.value.env).toEqual({});
  });

  it("requires a command", () => {
    const result = mcpInputFromForm(LOCAL_FORM_BASE);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/command/i);
  });

  it("requires env lines to be KEY=VALUE", () => {
    const result = mcpInputFromForm({ ...LOCAL_FORM_BASE, command: "node", envText: "JUSTAKEY" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/KEY=VALUE/);
    expect(result.error).toContain("JUSTAKEY");
  });
});

describe("validateMcpServerInput (local)", () => {
  it("accepts a local server with command, args, env and cwd", () => {
    const result = validateMcpServerInput({
      name: "files",
      type: "local",
      command: "npx",
      args: ["-y", "mcp"],
      env: { KEY: "v" },
      cwd: "/tmp",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      name: "files",
      type: "local",
      command: "npx",
      args: ["-y", "mcp"],
      env: { KEY: "v" },
      cwd: "/tmp",
    });
  });

  it("defaults args, env and cwd for a minimal local server", () => {
    const result = validateMcpServerInput({ name: "files", type: "local", command: "node" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      name: "files",
      type: "local",
      command: "node",
      args: [],
      env: {},
      cwd: null,
    });
  });

  it("rejects a local server without a command", () => {
    const result = validateMcpServerInput({ name: "files", type: "local" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/command/i);
  });

  it("rejects non-string args entries", () => {
    const result = validateMcpServerInput({
      name: "files",
      type: "local",
      command: "node",
      args: [1],
    });
    expect(result.ok).toBe(false);
  });
});

describe("importMcpServersJson (local)", () => {
  it("normalizes a command/args mcpServers entry into a local server", () => {
    const result = importMcpServersJson(
      JSON.stringify({
        mcpServers: {
          filesystem: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"] },
          python: { command: "uvx", env: { PYTHONPATH: "/opt" } },
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.servers).toEqual([
      {
        name: "filesystem",
        type: "local",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
        env: {},
        cwd: null,
      },
      {
        name: "python",
        type: "local",
        command: "uvx",
        args: [],
        env: { PYTHONPATH: "/opt" },
        cwd: null,
      },
    ]);
  });

  it("rejects a local entry with non-string args", () => {
    const result = importMcpServersJson(
      JSON.stringify({ mcpServers: { bad: { command: "npx", args: ["-y", 3] } } }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("bad");
  });

  it("rejects a local entry with non-string env values", () => {
    const result = importMcpServersJson(
      JSON.stringify({ mcpServers: { bad: { command: "npx", env: { KEY: 1 } } } }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects a local entry with an empty command", () => {
    const result = importMcpServersJson(JSON.stringify({ mcpServers: { bad: { command: "" } } }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("bad");
  });
});
