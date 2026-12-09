import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type * as ChannelsDb from "@/lib/server/channels/db";

let dir: string;
let file: string;
let mod: typeof ChannelsDb;

const LEGACY_SCHEMA = `CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  workspace_id TEXT,
  current_session_id TEXT,
  sync_buf TEXT NOT NULL DEFAULT '',
  account_id TEXT,
  user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

function resetDb(): void {
  const handle = (globalThis as { __piChannelsDb?: { close: () => void } }).__piChannelsDb;
  handle?.close();
  delete (globalThis as { __piChannelsDb?: unknown }).__piChannelsDb;
}

function seedLegacyChannel(id = "old-1"): void {
  const handle = new Database(file);
  handle.exec(LEGACY_SCHEMA);
  const now = "2024-01-01T00:00:00.000Z";
  handle
    .prepare("INSERT INTO channels (id,name,provider,status,created_at,updated_at) VALUES (?,?,?,?,?,?)")
    .run(id, "old", "wechat", "connected", now, now);
  handle.close();
}

function writeRaw(id: string, column: string, value: string): void {
  const handle = new Database(file);
  handle.prepare(`UPDATE channels SET ${column} = ? WHERE id = ?`).run(value, id);
  handle.close();
}

const DEFAULTS = {
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  toolNames: "all",
  sandboxPolicy: { mode: "workspace-write", approval: "never" },
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-channel-exec-config-"));
  file = join(dir, "channels.db");
  process.env.PI_WORK_CHANNELS_DB = file;
  resetDb();
  mod = await import("@/lib/server/channels/db");
});

afterEach(() => {
  resetDb();
  delete process.env.PI_WORK_CHANNELS_DB;
  rmSync(dir, { recursive: true, force: true });
});

describe("channel execution config columns", () => {
  it("backfills a database created before the execution config columns existed", () => {
    seedLegacyChannel();

    const channel = mod.getChannel("old-1");

    expect(channel).toMatchObject(DEFAULTS);
  });

  it("gives a freshly created channel a full execution config", () => {
    const created = mod.createChannel("新频道");

    expect(created).toMatchObject(DEFAULTS);
    expect(mod.getChannel(created.id)).toMatchObject(DEFAULTS);
  });

  it("round-trips every execution config field", () => {
    const created = mod.createChannel("往返");

    mod.updateChannel(created.id, {
      workspaceId: "/tmp/project",
      modelProvider: "anthropic",
      modelId: "claude-sonnet",
      thinkingLevel: "high",
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });

    expect(mod.getChannel(created.id)).toMatchObject({
      workspaceId: "/tmp/project",
      modelProvider: "anthropic",
      modelId: "claude-sonnet",
      thinkingLevel: "high",
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
  });

  it("takes the column defaults from the shared defaults", () => {
    mod.db();
    const handle = new Database(file);
    const columns = handle.prepare("PRAGMA table_info(channels)").all() as Array<{
      name: string;
      dflt_value: string | null;
    }>;
    handle.close();
    const storedDefault = (column: string) =>
      columns.find((entry) => entry.name === column)?.dflt_value?.replace(/^'|'$/g, "");

    expect(storedDefault("tool_names")).toBe(JSON.stringify(DEFAULTS.toolNames));
    expect(storedDefault("sandbox_policy")).toBe(JSON.stringify(DEFAULTS.sandboxPolicy));
  });

  it("falls back to the defaults when stored json is unreadable", () => {
    const created = mod.createChannel("坏数据");
    writeRaw(created.id, "tool_names", "{not json");
    writeRaw(created.id, "sandbox_policy", "\"disabled\"");

    expect(mod.getChannel(created.id)).toMatchObject(DEFAULTS);
  });

  it("keeps the execution config across a disable and enable cycle", () => {
    const created = mod.createChannel("停用");
    mod.updateChannel(created.id, {
      modelProvider: "openai",
      modelId: "gpt-5",
      thinkingLevel: "low",
      toolNames: ["read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });

    mod.updateChannel(created.id, { status: "disabled" });
    mod.updateChannel(created.id, { status: "connected" });

    expect(mod.getChannel(created.id)).toMatchObject({
      modelProvider: "openai",
      modelId: "gpt-5",
      thinkingLevel: "low",
      toolNames: ["read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
  });
});
