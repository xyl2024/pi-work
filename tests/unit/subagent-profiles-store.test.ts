import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;
let dbPath: string;
let dbCount = 0;

function resetStoreGlobals(): void {
  delete (globalThis as { __piSubagentsDb?: unknown }).__piSubagentsDb;
  delete (globalThis as { __piSubagentProfilesSeeded?: unknown }).__piSubagentProfilesSeeded;
}

function writeProfilesDb(
  path: string,
  version: number,
  rows: ReadonlyArray<{ name: string; description?: string }>,
): void {
  const db = new Database(path);
  db.exec(`
    CREATE TABLE subagent_profiles (
      name           TEXT PRIMARY KEY,
      description    TEXT NOT NULL,
      system_prompt  TEXT NOT NULL,
      inherit_system_prompt INTEGER NOT NULL DEFAULT 0,
      tools          TEXT NOT NULL,
      model_provider TEXT,
      model_id       TEXT,
      thinking_level TEXT NOT NULL,
      sandbox_policy TEXT,
      permission_mode TEXT,
      bot            TEXT NOT NULL,
      timeout_ms     INTEGER NOT NULL,
      builtin        INTEGER NOT NULL DEFAULT 0,
      created_at     INTEGER NOT NULL,
      updated_at     INTEGER NOT NULL
    );
  `);
  const insert = db.prepare(`
    INSERT INTO subagent_profiles
      (name, description, system_prompt, inherit_system_prompt, tools, model_provider, model_id,
       thinking_level, sandbox_policy, bot, timeout_ms, builtin, created_at, updated_at)
    VALUES (?, ?, ?, 0, '["read"]', NULL, NULL, 'off', NULL, '{}', 30000, 1, 1, 1)
  `);
  for (const row of rows) insert.run(row.name, row.description ?? "seed", `${row.name} prompt`);
  db.pragma(`user_version = ${version}`);
  db.close();
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-subagents-"));
});

beforeEach(() => {
  dbCount += 1;
  dbPath = join(dir, `subagents-${dbCount}.db`);
  process.env.PI_WORK_SUBAGENTS_DB = dbPath;
  resetStoreGlobals();
});

afterAll(() => {
  resetStoreGlobals();
  delete process.env.PI_WORK_SUBAGENTS_DB;
  rmSync(dir, { recursive: true, force: true });
});

const DEFAULT_POLICY: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

describe("subagent profile store", () => {
  it("seeds the built-ins into an empty database", async () => {
    resetStoreGlobals();
    const { listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    const profiles = listSubagentProfiles();
    expect(profiles.map((profile) => profile.name).sort()).toEqual([
      "code_reviewer",
      "codebase_explorer",
      "implementer",
    ]);
    for (const profile of profiles) {
      expect(profile.builtin).toBe(true);
      if (!profile.inheritSystemPrompt) expect(profile.systemPrompt.length).toBeGreaterThan(0);
      expect(profile.tools).toContain("read");
      expect(profile.tools).not.toContain("codemode");
      expect(profile.tools).not.toContain("tool_search");
      expect(profile.bot.shapeId).toBeTruthy();
      expect(profile.timeoutMs).toBeGreaterThanOrEqual(10_000);
      expect(profile.sandboxPolicy).toEqual(DEFAULT_POLICY);
    }

    const implementer = profiles.find((profile) => profile.name === "implementer");
    expect(implementer).toMatchObject({
      inheritSystemPrompt: true,
      systemPrompt: "",
      tools: ["read", "edit", "write", "bash"],
      model: null,
      thinkingLevel: "off",
      timeoutMs: 30 * 60 * 1000,
    });
  });

  it("adds the implementer built-in when upgrading a pre-versioned database", async () => {
    const upgradePath = join(dir, "upgrade.db");
    const legacy = new Database(upgradePath);
    legacy.exec(`
      CREATE TABLE subagent_profiles (
        name           TEXT PRIMARY KEY,
        description    TEXT NOT NULL,
        system_prompt  TEXT NOT NULL,
        tools          TEXT NOT NULL,
        model_provider TEXT,
        model_id       TEXT,
        thinking_level TEXT NOT NULL,
        bot            TEXT NOT NULL,
        timeout_ms     INTEGER NOT NULL,
        builtin        INTEGER NOT NULL DEFAULT 0,
        created_at     INTEGER NOT NULL,
        updated_at     INTEGER NOT NULL
      );
    `);
    legacy
      .prepare(
        `
      INSERT INTO subagent_profiles
        (name, description, system_prompt, tools, thinking_level, bot, timeout_ms, builtin, created_at, updated_at)
      VALUES ('codebase_explorer', 'old', 'old prompt', '["read"]', 'off', '{}', 10000, 1, 1, 1)
    `,
      )
      .run();
    legacy.close();

    process.env.PI_WORK_SUBAGENTS_DB = upgradePath;
    resetStoreGlobals();
    const { deleteSubagentProfile, listSubagentProfiles } = await import("@/lib/server/subagent-profiles");

    const { getSubagentDb } = await import("@/lib/server/subagent-store");
    const upgraded = listSubagentProfiles();
    expect(upgraded.map((profile) => profile.name).sort()).toEqual(["codebase_explorer", "implementer"]);
    expect(upgraded.find((profile) => profile.name === "codebase_explorer")?.sandboxPolicy).toEqual(DEFAULT_POLICY);
    const implementer = upgraded.find((profile) => profile.name === "implementer");
    expect(implementer?.inheritSystemPrompt).toBe(true);
    expect(implementer?.tools).toEqual(["read", "edit", "write", "bash"]);
    expect(implementer?.sandboxPolicy).toEqual(DEFAULT_POLICY);
    const columns = (
      getSubagentDb().prepare("PRAGMA table_info(subagent_profiles)").all() as Array<{ name: string }>
    ).map((column) => column.name);
    expect(columns).toContain("sandbox_policy");

    expect(deleteSubagentProfile("implementer")).toBe(true);
    resetStoreGlobals();
    const reloaded = (await import("@/lib/server/subagent-profiles")).listSubagentProfiles();
    expect(reloaded.map((profile) => profile.name)).not.toContain("implementer");

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });

  it("adds no new built-ins when upgrading a version 1 database", async () => {
    const upgradePath = join(dir, "v1-upgrade.db");
    writeProfilesDb(upgradePath, 1, [
      { name: "codebase_explorer" },
      { name: "code_reviewer" },
      { name: "implementer" },
    ]);

    process.env.PI_WORK_SUBAGENTS_DB = upgradePath;
    resetStoreGlobals();
    const { listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    const { getSubagentDb } = await import("@/lib/server/subagent-store");

    const names = listSubagentProfiles()
      .map((profile) => profile.name)
      .sort();
    expect(names).toEqual(["code_reviewer", "codebase_explorer", "implementer"]);
    expect(getSubagentDb().pragma("user_version", { simple: true })).toBe(3);

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });

  it("keeps user-edited built-ins when upgrading to version 3", async () => {
    const upgradePath = join(dir, "v1-custom.db");
    writeProfilesDb(upgradePath, 1, [
      { name: "codebase_explorer", description: "mine" },
      { name: "implementer", description: "my implementer" },
    ]);

    process.env.PI_WORK_SUBAGENTS_DB = upgradePath;
    resetStoreGlobals();
    const { listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    const profiles = listSubagentProfiles();
    expect(profiles.map((profile) => profile.name).sort()).toEqual(["codebase_explorer", "implementer"]);
    expect(profiles.find((profile) => profile.name === "codebase_explorer")?.description).toBe("mine");
    expect(profiles.find((profile) => profile.name === "implementer")?.description).toBe("my implementer");

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });

  it("removes the builtin web_searcher when upgrading a version 2 database", async () => {
    const upgradePath = join(dir, "v2-remove-web-searcher.db");
    writeProfilesDb(upgradePath, 2, [
      { name: "codebase_explorer" },
      { name: "code_reviewer" },
      { name: "implementer" },
      { name: "web_searcher" },
    ]);

    process.env.PI_WORK_SUBAGENTS_DB = upgradePath;
    resetStoreGlobals();
    const { listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    const { getSubagentDb } = await import("@/lib/server/subagent-store");

    const names = listSubagentProfiles().map((profile) => profile.name);
    expect(names).not.toContain("web_searcher");
    expect(getSubagentDb().pragma("user_version", { simple: true })).toBe(3);

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });

  it("keeps a custom profile named web_searcher when upgrading", async () => {
    const upgradePath = join(dir, "v2-custom-web-searcher.db");
    writeProfilesDb(upgradePath, 2, [{ name: "codebase_explorer" }]);
    const db = new Database(upgradePath);
    db.prepare(
      `INSERT INTO subagent_profiles
        (name, description, system_prompt, inherit_system_prompt, tools, model_provider, model_id,
         thinking_level, sandbox_policy, bot, timeout_ms, builtin, created_at, updated_at)
       VALUES ('web_searcher', 'custom', 'p', 0, '["read"]', NULL, NULL, 'off', NULL, '{}', 30000, 0, 1, 1)`,
    ).run();
    db.close();

    process.env.PI_WORK_SUBAGENTS_DB = upgradePath;
    resetStoreGlobals();
    const { listSubagentProfiles } = await import("@/lib/server/subagent-profiles");

    expect(listSubagentProfiles().map((profile) => profile.name)).toContain("web_searcher");

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });

  it("creates, updates and deletes a custom profile", async () => {
    resetStoreGlobals();
    const { createSubagentProfile, deleteSubagentProfile, getSubagentProfile, updateSubagentProfile } =
      await import("@/lib/server/subagent-profiles");

    const created = createSubagentProfile({
      name: "docs_writer",
      description: "Writes documentation.",
      systemPrompt: "Write docs.",
      tools: ["read", "write"],
      model: { provider: "anthropic", modelId: "claude" },
      thinkingLevel: "low",
      sandboxPolicy: { mode: "full-access", approval: "never" },
      bot: { expression: 3, stateKey: "writing", shapeId: "cloud", parts: ["hands"], accessories: [] },
      timeoutMs: 60_000,
    });
    expect(created.builtin).toBe(false);
    expect(created.model).toEqual({ provider: "anthropic", modelId: "claude" });
    expect(created.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });

    const updated = updateSubagentProfile({
      ...created,
      description: "Updated.",
      tools: ["read"],
      sandboxPolicy: DEFAULT_POLICY,
    });
    expect(updated.description).toBe("Updated.");
    expect(updated.tools).toEqual(["read"]);
    expect(updated.sandboxPolicy).toEqual(DEFAULT_POLICY);
    expect(getSubagentProfile("docs_writer")?.sandboxPolicy).toEqual(DEFAULT_POLICY);
    expect(updated.updatedAt).toBeGreaterThanOrEqual(updated.createdAt);

    expect(getSubagentProfile("docs_writer")).not.toBeNull();
    expect(deleteSubagentProfile("docs_writer")).toBe(true);
    expect(getSubagentProfile("docs_writer")).toBeNull();
    expect(deleteSubagentProfile("docs_writer")).toBe(false);
  });

  it("stores memory in a profile tool set so the child session may write it", async () => {
    resetStoreGlobals();
    const { createSubagentProfile, getSubagentProfile, updateSubagentProfile } =
      await import("@/lib/server/subagent-profiles");

    const created = createSubagentProfile({
      name: "memory_writer",
      description: "Writes memory.",
      systemPrompt: "Keep memory tidy.",
      tools: ["read", "memory"],
      model: null,
      bot: { expression: 3, stateKey: "writing", shapeId: "cloud", parts: ["hands"], accessories: [] },
      thinkingLevel: "off",
      timeoutMs: 60_000,
    });
    expect(created.tools).toEqual(["read", "memory"]);
    expect(getSubagentProfile("memory_writer")!.tools).toEqual(["read", "memory"]);

    const updated = updateSubagentProfile({ ...created, tools: ["read"] });
    expect(updated.tools).toEqual(["read"]);
  });

  it("lets a built-in profile's sandbox policy be edited", async () => {
    resetStoreGlobals();
    const { getSubagentProfile, updateSubagentProfile } = await import("@/lib/server/subagent-profiles");
    const explorer = getSubagentProfile("codebase_explorer")!;
    expect(explorer.sandboxPolicy).toEqual(DEFAULT_POLICY);
    const updated = updateSubagentProfile({
      ...explorer,
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
    expect(updated.builtin).toBe(true);
    expect(updated.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });
    expect(getSubagentProfile("codebase_explorer")?.sandboxPolicy).toEqual({
      mode: "full-access",
      approval: "never",
    });
    updateSubagentProfile({ ...explorer, sandboxPolicy: DEFAULT_POLICY });
  });

  it("reads a legacy permission_mode column as the policy it stood for", async () => {
    resetStoreGlobals();
    const { getSubagentDb } = await import("@/lib/server/subagent-store");
    const { getSubagentProfile, listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    listSubagentProfiles();
    const insert = getSubagentDb().prepare(`
      INSERT INTO subagent_profiles
        (name, description, system_prompt, inherit_system_prompt, tools, model_provider, model_id,
         thinking_level, sandbox_policy, permission_mode, bot, timeout_ms, builtin, created_at, updated_at)
      VALUES (?, 'd', 'p', 0, '["read"]', NULL, NULL, 'off', ?, ?, '{}', 30000, 0, 1, 1)
    `);
    const cases: Array<[string, string | null, string | null, unknown]> = [
      ["legacy_null_mode", null, null, DEFAULT_POLICY],
      ["legacy_empty_mode", null, "", DEFAULT_POLICY],
      ["legacy_unknown_mode", null, "yolo", DEFAULT_POLICY],
      ["legacy_auto_deny", null, "auto_deny", DEFAULT_POLICY],
      ["legacy_full_access", null, "full_access", { mode: "full-access", approval: "never" }],
      [
        "stored_policy",
        JSON.stringify({ mode: "read-only", approval: "ask" }),
        "full_access",
        { mode: "read-only", approval: "ask" },
      ],
    ];
    for (const [name, stored, legacy, expected] of cases) {
      insert.run(name, stored, legacy);
      expect(getSubagentProfile(name)?.sandboxPolicy).toEqual(expected);
    }
  });

  it("writes only the new shape when a profile is saved", async () => {
    resetStoreGlobals();
    const { getSubagentDb } = await import("@/lib/server/subagent-store");
    const { createSubagentProfile } = await import("@/lib/server/subagent-profiles");
    createSubagentProfile({
      name: "shape_writer",
      description: "d",
      systemPrompt: "p",
      tools: ["read"],
      model: null,
      thinkingLevel: "off",
      sandboxPolicy: { mode: "read-only", approval: "never" },
      bot: { expression: 3, stateKey: "writing", shapeId: "cloud", parts: [], accessories: [] },
      timeoutMs: 60_000,
    });
    const row = getSubagentDb()
      .prepare("SELECT sandbox_policy, permission_mode FROM subagent_profiles WHERE name = 'shape_writer'")
      .get() as { sandbox_policy: string | null; permission_mode: string | null };
    expect(JSON.parse(row.sandbox_policy ?? "null")).toEqual({ mode: "read-only", approval: "never" });
    expect(row.permission_mode).toBeNull();
  });

  it("refuses a duplicate name", async () => {
    resetStoreGlobals();
    const { createSubagentProfile, SubagentProfileError } = await import("@/lib/server/subagent-profiles");
    const input = {
      name: "dup",
      description: "d",
      systemPrompt: "p",
      tools: [] as string[],
      model: null,
      thinkingLevel: "off" as const,
      bot: { expression: 0, stateKey: "idle", shapeId: "blob", parts: [], accessories: [] },
      timeoutMs: 30_000,
    };
    createSubagentProfile(input);
    expect(() => createSubagentProfile(input)).toThrow(SubagentProfileError);
  });

  it("renames a legacy subagent_tasks column on open", async () => {
    resetStoreGlobals();
    const legacyPath = join(dir, "legacy.db");
    const legacy = new Database(legacyPath);
    legacy.exec(`
      CREATE TABLE subagent_tasks (
        task_id TEXT PRIMARY KEY,
        parent_session_id TEXT NOT NULL,
        child_session_id TEXT,
        subagent_type TEXT NOT NULL,
        description TEXT NOT NULL,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        result TEXT,
        error TEXT,
        -- request_id is already part of the schema this legacy fixture models;
        -- this test is about the subagent_type -> subagent_name rename.
        request_id TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER
      );
    `);
    legacy
      .prepare(
        `
      INSERT INTO subagent_tasks
        (task_id, parent_session_id, subagent_type, description, prompt, status, created_at)
      VALUES ('t1', 'p1', 'codebase_explorer', 'd', 'p', 'completed', 1)
    `,
      )
      .run();
    legacy.close();

    process.env.PI_WORK_SUBAGENTS_DB = legacyPath;
    resetStoreGlobals();
    const { listSubagentTasks } = await import("@/lib/server/subagent-store");
    const tasks = listSubagentTasks("p1");
    expect(tasks).toHaveLength(1);
    expect(tasks[0].subagentName).toBe("codebase_explorer");

    process.env.PI_WORK_SUBAGENTS_DB = dbPath;
    resetStoreGlobals();
  });
});

describe("profile tool-name migration", () => {
  it("migrates a stored pre-rename tool name on load", async () => {
    resetStoreGlobals();
    const { getSubagentDb } = await import("@/lib/server/subagent-store");
    const { getSubagentProfile, listSubagentProfiles } = await import("@/lib/server/subagent-profiles");
    listSubagentProfiles();
    getSubagentDb()
      .prepare(
        `
      INSERT INTO subagent_profiles
        (name, description, system_prompt, inherit_system_prompt, tools, model_provider, model_id,
         thinking_level, bot, timeout_ms, builtin, created_at, updated_at)
      VALUES ('legacy_tools', 'd', 'p', 0, '["read","spawn_subagent"]', NULL, NULL,
              'off', '{}', 30000, 0, 1, 1)
    `,
      )
      .run();

    expect(getSubagentProfile("legacy_tools")!.tools).toEqual(["read", "subagent"]);
  });
});

describe("normalizeSubagentProfileInput", () => {
  it("rejects an invalid name and empty prompt", async () => {
    const { normalizeSubagentProfileInput, SubagentProfileError } = await import("@/lib/server/subagent-profiles");
    expect(() => normalizeSubagentProfileInput({ name: "Bad Name", description: "d", systemPrompt: "p" })).toThrow(
      SubagentProfileError,
    );
    expect(() => normalizeSubagentProfileInput({ name: "ok", description: "d", systemPrompt: "" })).toThrow(
      SubagentProfileError,
    );
  });

  it("allows an empty prompt only when it inherits the parent prompt", async () => {
    const { normalizeSubagentProfileInput, SubagentProfileError } = await import("@/lib/server/subagent-profiles");
    expect(() =>
      normalizeSubagentProfileInput({
        name: "inherits",
        description: "d",
        systemPrompt: "",
        tools: ["read"],
        inheritSystemPrompt: true,
      }),
    ).not.toThrow();
    expect(() =>
      normalizeSubagentProfileInput({
        name: "inherits",
        description: "d",
        systemPrompt: "",
        tools: ["read"],
        inheritSystemPrompt: false,
      }),
    ).toThrow(SubagentProfileError);

    const inherited = normalizeSubagentProfileInput({
      name: "inherits",
      description: "d",
      systemPrompt: "fallback",
      tools: ["read"],
      inheritSystemPrompt: true,
    });
    expect(inherited.inheritSystemPrompt).toBe(true);
  });

  it("defaults and normalizes optional fields", async () => {
    const { normalizeSubagentProfileInput } = await import("@/lib/server/subagent-profiles");
    const input = normalizeSubagentProfileInput({
      name: "my_agent",
      description: "  hello  ",
      systemPrompt: "  do things  ",
      tools: ["read", "read", ""],
    });
    expect(input.description).toBe("hello");
    expect(input.systemPrompt).toBe("do things");
    expect(input.tools).toEqual(["read"]);
    expect(input.model).toBeNull();
    expect(input.inheritSystemPrompt).toBe(false);
    expect(input.thinkingLevel).toBe("off");
    expect(input.sandboxPolicy).toEqual(DEFAULT_POLICY);
    expect(input.timeoutMs).toBeGreaterThan(0);
    expect(input.bot.shapeId).toBeTruthy();
  });

  it("caps the tool list at the shared SUBAGENT_MAX_TOOLS limit", async () => {
    const { normalizeSubagentProfileInput, SubagentProfileError } = await import("@/lib/server/subagent-profiles");
    const { SUBAGENT_MAX_TOOLS } = await import("@/lib/shared/subagent");
    const tools = Array.from({ length: SUBAGENT_MAX_TOOLS + 1 }, (_, index) => `tool_${index}`);

    expect(() => normalizeSubagentProfileInput({ name: "capped", description: "d", systemPrompt: "p", tools })).toThrow(
      SubagentProfileError,
    );
    expect(() =>
      normalizeSubagentProfileInput({
        name: "at-cap",
        description: "d",
        systemPrompt: "p",
        tools: tools.slice(0, SUBAGENT_MAX_TOOLS),
      }),
    ).not.toThrow();
  });

  it("round-trips the sandbox policy and rejects unknown values", async () => {
    const { normalizeSubagentProfileInput, SubagentProfileError } = await import("@/lib/server/subagent-profiles");
    const base = { name: "modes", description: "d", systemPrompt: "p", tools: ["read"] };
    const fullAccess = { mode: "full-access", approval: "never" } as const;
    expect(normalizeSubagentProfileInput({ ...base, sandboxPolicy: fullAccess }).sandboxPolicy).toEqual(fullAccess);
    expect(normalizeSubagentProfileInput({ ...base, sandboxPolicy: DEFAULT_POLICY }).sandboxPolicy).toEqual(
      DEFAULT_POLICY,
    );
    expect(normalizeSubagentProfileInput({ ...base, permissionMode: "full_access" } as never).sandboxPolicy).toEqual({
      mode: "full-access",
      approval: "never",
    });
    for (const sandboxPolicy of ["yolo", "", { mode: "yolo", approval: "ask" }, { approval: "ask" }]) {
      expect(() => normalizeSubagentProfileInput({ ...base, sandboxPolicy } as never)).toThrow(SubagentProfileError);
    }
  });
});
