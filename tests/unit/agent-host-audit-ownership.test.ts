import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { openLlmAuditDb, listProviderCalls } from "@/lib/server/llm-audit-db";
import { getTokenAuditDb } from "@/lib/server/token-audit-db";
import { recordCall } from "@/lib/server/token-audit-store";
import { prepareAgentHostAuditDatabases } from "@/lib/server/agent-host/audit-databases";
import { migrateAuditDatabases } from "@/lib/server/audit-databases";
import type { ProviderCall } from "@/lib/shared/llm-audit-types";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

let dir: string;
let counter = 0;
const originalFetch = globalThis.fetch;
const originalLogFile = process.env.PI_WORK_LOG_FILE;

interface AuditGlobals {
  __piLlmAuditDb?: { close: () => void };
  __piLlmAuditLastPrune?: number;
  __piLlmAuditMigrate?: boolean;
  __piTokenAuditDb?: { close: () => void };
  __piTokenAuditMigrate?: boolean;
  __piLlmFetchOrig?: typeof fetch;
  __piLlmAuditHosts?: Set<string>;
}

const globals = globalThis as AuditGlobals;

function resetAuditGlobals(): void {
  globals.__piLlmAuditDb?.close();
  delete globals.__piLlmAuditDb;
  delete globals.__piLlmAuditLastPrune;
  delete globals.__piLlmAuditMigrate;
  globals.__piTokenAuditDb?.close();
  delete globals.__piTokenAuditDb;
  delete globals.__piTokenAuditMigrate;
  delete globals.__piLlmAuditHosts;
  globalThis.fetch = originalFetch;
  if (globals.__piLlmFetchOrig) delete globals.__piLlmFetchOrig;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-agent-host-audit-"));
  process.env.PI_WORK_LOG_FILE = "off";
  process.env.PI_WORK_LLM_AUDIT_RETENTION_DAYS = "0";
});

beforeEach(() => {
  switchToFreshDbs();
});

function switchToFreshDbs(): void {
  resetAuditGlobals();
  const name = `case-${++counter}`;
  process.env.PI_WORK_LLM_AUDIT_DB = join(dir, `${name}-llm-audit.db`);
  process.env.PI_WORK_TOKEN_AUDIT_DB = join(dir, `${name}-token-audit.db`);
}

afterEach(() => {
  resetAuditGlobals();
});

afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  resetAuditGlobals();
  delete process.env.PI_WORK_LLM_AUDIT_DB;
  delete process.env.PI_WORK_TOKEN_AUDIT_DB;
  delete process.env.PI_WORK_LLM_AUDIT_RETENTION_DAYS;
  if (originalLogFile === undefined) delete process.env.PI_WORK_LOG_FILE;
  else process.env.PI_WORK_LOG_FILE = originalLogFile;
  rmSync(dir, { recursive: true, force: true });
});

function migrateAsMother(): void {
  migrateAuditDatabases();
}

function openAsHost(): void {
  resetAuditGlobals();
  prepareAgentHostAuditDatabases();
}

function tableNames(db: { prepare: (sql: string) => { all: () => unknown } }): string[] {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{
    name: string;
  }>;
  return rows.map((row) => row.name);
}

describe("audit database ownership", () => {
  it("creates the audit schema on the mother side", () => {
    migrateAsMother();
    expect(tableNames(getTokenAuditDb())).toContain("token_calls");
    expect(tableNames(openLlmAuditDb())).toContain("provider_calls");
  });

  it("leaves the schema alone when opened as the host", () => {
    openAsHost();
    expect(tableNames(getTokenAuditDb())).toEqual([]);
    expect(tableNames(openLlmAuditDb({ migrate: false }))).toEqual([]);
  });

  it("writes audit rows into the schema the mother created", () => {
    migrateAsMother();
    openAsHost();

    recordCall({
      sessionId: "session-1",
      messageId: "message-1",
      source: "user",
      provider: "provider-1",
      modelId: "model-1",
      api: "openai-completions",
      ts: 1_700_000_000_000,
      inputTokens: 11,
      outputTokens: 22,
      cacheReadTokens: 3,
      cacheWriteTokens: 4,
      costInput: 0.01,
      costOutput: 0.02,
      costRead: 0.003,
      costWrite: 0.004,
      costTotal: 0.037,
      durationMs: 900,
      error: null,
    });

    const db = getTokenAuditDb();
    const rows = db.prepare("SELECT * FROM token_calls").all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      session_id: "session-1",
      message_id: "message-1",
      source: "user",
      provider: "provider-1",
      model_id: "model-1",
      input_tokens: 11,
      output_tokens: 22,
      cache_read_tokens: 3,
      cache_write_tokens: 4,
      cost_total: 0.037,
      duration_ms: 900,
      error: null,
    });
  });
});

function fakeProviderFetch(): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ id: "chatcmpl-1", choices: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
}

function providerRow(row: ProviderCall): Record<string, unknown> {
  return {
    sessionId: row.sessionId,
    source: row.source,
    provider: row.provider,
    modelId: row.modelId,
    api: row.api,
    url: row.url,
    attempt: row.attempt,
    status: row.status,
    requestBody: row.requestBody,
  };
}

function fixtureSnapshot() {
  return {
    sessionId: "session-1",
    sessionFile: "",
    toolSelection: "all",
    permissionMode: "confirm",
    isBackgroundSession: false,
    model: null,
    source: "user",
    isAlive: true,
    isRunning: false,
    isCompacting: false,
    systemPrompt: "",
  };
}

async function turnProviderRow(mode: "in-process" | "host"): Promise<Record<string, unknown> | null> {
  switchToFreshDbs();
  migrateAsMother();
  openAsHost();

  globals.__piLlmAuditHosts = new Set(["api.provider.test"]);
  globalThis.fetch = fakeProviderFetch();

  const fake = createFakeAgentSession();
  const sessionPrompt = fake.inner.prompt;
  let providerCall: Promise<unknown> = Promise.resolve();
  fake.inner.prompt = async (text: string) => {
    await sessionPrompt(text);
    providerCall = globalThis.fetch("https://api.provider.test/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "model-x", messages: [] }),
    });
  };
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dir);
  wrapper.start();

  let agent: { send(command: Record<string, unknown>): Promise<unknown> } = wrapper;
  if (mode === "host") {
    const pair = createMemoryLinkPair();
    const host = createAgentHost({
      link: pair.host,
      idleExitMs: 60_000,
      openSession: async () => ({ runtime: wrapper }),
      onStop: () => {},
    });
    pair.host.onFrame((frame) => {
      if (frame.type === "command") host.handleCommand(frame);
    });
    const runtime = createAgentHostRuntime({
      link: pair.mother,
      request: { sessionId: "session-1", sessionFile: "/tmp/session-1.jsonl", cwd: dir, source: "user" },
    });
    await runtime.ready();
    agent = runtime;
  }

  await agent.send({ type: "prompt", message: "hello" });
  await providerCall;

  const { rows, total } = listProviderCalls({ limit: 10, offset: 0 });
  expect(total).toBe(1);
  return rows[0] ? providerRow(rows[0]) : null;
}

describe("llm audit on the turn path", () => {
  it("records the same provider call shape in both modes", async () => {
    const inProcess = await turnProviderRow("in-process");
    const hosted = await turnProviderRow("host");
    expect(hosted).toEqual(inProcess);
    expect(hosted).toMatchObject({
      sessionId: "session-1",
      source: "user",
      modelId: "model-x",
      status: 200,
    });
  });

  it("reads audit rows through a second connection", async () => {
    const written = await turnProviderRow("host");
    expect(written).not.toBeNull();

    globals.__piLlmAuditDb?.close();
    delete globals.__piLlmAuditDb;

    const reopened = listProviderCalls({ limit: 10, offset: 0 });
    expect(reopened.total).toBe(1);
    expect(reopened.rows[0] ? providerRow(reopened.rows[0]) : null).toEqual(written);
  });

  it("leaves the fetch intercept to the side that runs the turn", async () => {
    const pair = createMemoryLinkPair();
    pair.host.onFrame((frame) => {
      if (frame.type !== "command") return;
      const result = frame.command.kind === "open_session" ? fixtureSnapshot() : null;
      pair.host.send({ type: "response", id: frame.id, ok: true, result });
    });
    const runtime = createAgentHostRuntime({
      link: pair.mother,
      request: { sessionId: "session-1", sessionFile: null, cwd: dir, source: "user" },
    });
    await runtime.ready();
    await runtime.send({ type: "prompt", message: "hello" });

    expect(globalThis.fetch).toBe(originalFetch);
    expect(globals.__piLlmFetchOrig).toBeUndefined();
    expect(globals.__piTokenAuditDb).toBeUndefined();
  });
});
