import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAgentDefaultModel, writeAgentDefaultModel } from "@/lib/server/agent-settings";
import { GET, PUT } from "@/app/api/agent-settings/default-model/route";

let agentDir: string;
const previousDir = process.env.PI_CODING_AGENT_DIR;

function settingsPath(): string {
  return join(agentDir, "settings.json");
}

function writeSettings(value: unknown): void {
  writeFileSync(settingsPath(), JSON.stringify(value, null, 2), "utf8");
}

function readSettings(): Record<string, unknown> {
  return JSON.parse(readFileSync(settingsPath(), "utf8")) as Record<string, unknown>;
}

function put(body: unknown): Promise<Response> {
  return PUT(
    new Request("http://localhost/api/agent-settings/default-model", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  agentDir = mkdtempSync(join(tmpdir(), "pi-work-default-model-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(() => {
  if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousDir;
  rmSync(agentDir, { recursive: true, force: true });
});

describe("agent default model", () => {
  it("reads null when no default is configured", async () => {
    writeSettings({ retry: { enabled: false } });
    await expect(readAgentDefaultModel()).resolves.toBeNull();
  });

  it("ignores a half-set default (provider without modelId)", async () => {
    writeSettings({ defaultProvider: "minimax-cn" });
    await expect(readAgentDefaultModel()).resolves.toBeNull();
  });

  it("writes the default next to other settings", async () => {
    writeSettings({ retry: { enabled: false }, defaultProvider: "old", defaultModel: "old-model" });

    await writeAgentDefaultModel({ provider: "minimax-cn", modelId: "MiniMax-M3" });

    expect(readSettings()).toEqual({
      retry: { enabled: false },
      defaultProvider: "minimax-cn",
      defaultModel: "MiniMax-M3",
    });
    await expect(readAgentDefaultModel()).resolves.toEqual({
      provider: "minimax-cn",
      modelId: "MiniMax-M3",
    });
  });

  it("clears the default without touching other settings", async () => {
    writeSettings({ retry: { enabled: false }, defaultProvider: "p", defaultModel: "m" });

    await writeAgentDefaultModel(null);

    expect(readSettings()).toEqual({ retry: { enabled: false } });
  });

  it("GET returns the configured default model", async () => {
    writeSettings({ defaultProvider: "minimax-cn", defaultModel: "MiniMax-M3" });

    const res = await GET();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ defaultModel: { provider: "minimax-cn", modelId: "MiniMax-M3" } });
  });

  it("PUT validates provider and modelId", async () => {
    await expect((await put({ provider: "p" })).status).toBe(400);
    await expect((await put({ provider: " ", modelId: "m" })).status).toBe(400);
    await expect((await put({ provider: "p", modelId: " " })).status).toBe(400);
  });

  it("PUT writes the default and reports success", async () => {
    const res = await put({ provider: "minimax-cn", modelId: "MiniMax-M3" });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true });
    expect(readSettings()).toEqual({ defaultProvider: "minimax-cn", defaultModel: "MiniMax-M3" });
  });
});
