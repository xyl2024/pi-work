import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openLlmAuditDb } from "@/lib/server/llm-audit-db";
import { openTokenAuditDb } from "@/lib/server/token-audit-db";
import { openSubagentDb } from "@/lib/server/subagent-store";
import { getSchedulerDb } from "@/lib/server/scheduler/db";
import { db as channelsDb } from "@/lib/server/channels/db";
import { claimSchemaOwnership, declineSchemaOwnership, ownsSchemaMigrations } from "@/lib/server/schema-ownership";

interface Handle {
  prepare(sql: string): { all: () => unknown };
  close(): void;
}

interface Column {
  name: string;
}

interface DatabaseGlobals {
  __piLlmAuditDb?: Handle;
  __piTokenAuditDb?: Handle;
  __piSubagentsDb?: Handle;
  __piSchedulerDb?: Handle;
  __piSchedulerMigrated?: boolean;
  __piChannelsDb?: Handle;
}

const globals = globalThis as DatabaseGlobals;

const originalLogFile = process.env.PI_WORK_LOG_FILE;

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pi-work-schema-ownership-"));
  process.env.PI_WORK_LOG_FILE = "off";
});

afterAll(() => {
  if (originalLogFile === undefined) delete process.env.PI_WORK_LOG_FILE;
  else process.env.PI_WORK_LOG_FILE = originalLogFile;
  rmSync(dir, { recursive: true, force: true });
});

function tableNames(db: Handle): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{
    name: string;
  }>;
  return rows.map((row) => row.name);
}

function columnNames(db: Handle, table: string): string[] {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Column[];
  return rows.map((row) => row.name);
}

interface DatabaseCase {
  label: string;
  envVar: string;
  open: () => Handle;
  tables: string[];
  reset: () => void;
}

const cases: DatabaseCase[] = [
  {
    label: "token audit",
    envVar: "PI_WORK_TOKEN_AUDIT_DB",
    open: () => openTokenAuditDb({ migrate: true }),
    tables: ["model_calls", "token_calls"],
    reset: () => {
      globals.__piTokenAuditDb?.close();
      delete globals.__piTokenAuditDb;
    },
  },
  {
    label: "llm audit",
    envVar: "PI_WORK_LLM_AUDIT_DB",
    open: () => openLlmAuditDb({ migrate: true }),
    tables: ["provider_calls"],
    reset: () => {
      globals.__piLlmAuditDb?.close();
      delete globals.__piLlmAuditDb;
    },
  },
  {
    label: "subagent store",
    envVar: "PI_WORK_SUBAGENTS_DB",
    open: () => openSubagentDb({ migrate: true }),
    tables: ["subagent_profiles", "subagent_task_seq", "subagent_tasks"],
    reset: () => {
      globals.__piSubagentsDb?.close();
      delete globals.__piSubagentsDb;
    },
  },
  {
    label: "scheduler",
    envVar: "PI_WORK_SCHEDULER_DB",
    open: () => getSchedulerDb(),
    tables: ["scheduled_tasks", "task_runs"],
    reset: () => {
      globals.__piSchedulerDb?.close();
      delete globals.__piSchedulerDb;
      delete globals.__piSchedulerMigrated;
    },
  },
  {
    label: "channels",
    envVar: "PI_WORK_CHANNELS_DB",
    open: () => channelsDb(),
    tables: ["channel_messages", "channels"],
    reset: () => {
      globals.__piChannelsDb?.close();
      delete globals.__piChannelsDb;
    },
  },
];

function openOnFreshFile(entry: DatabaseCase, name: string): Handle {
  entry.reset();
  process.env[entry.envVar] = path.join(dir, `${name}.db`);
  return entry.open();
}

describe("schema migrations belong to the process that claims them", () => {
  it("defaults to the claiming role", () => {
    expect(ownsSchemaMigrations()).toBe(true);
  });

  it("leaves every database without a schema when the process declines", () => {
    declineSchemaOwnership();
    try {
      for (const entry of cases) {
        const db = openOnFreshFile(entry, `declined-${entry.label.replace(/ /g, "-")}`);
        expect(tableNames(db), entry.label).toEqual([]);
        entry.reset();
      }
    } finally {
      claimSchemaOwnership();
    }
  });

  it("creates the schema for every database when the process claims it", () => {
    claimSchemaOwnership();
    for (const entry of cases) {
      const db = openOnFreshFile(entry, `claimed-${entry.label.replace(/ /g, "-")}`);
      expect(tableNames(db), entry.label).toEqual(entry.tables);
      entry.reset();
    }
  });

  it("keeps later column migrations on the claiming side too", () => {
    declineSchemaOwnership();
    try {
      const declined = openOnFreshFile(cases[4] as DatabaseCase, "declined-columns");
      expect(tableNames(declined)).toEqual([]);
      cases[4]?.reset();
    } finally {
      claimSchemaOwnership();
    }
    const claimed = openOnFreshFile(cases[4] as DatabaseCase, "claimed-columns");
    expect(columnNames(claimed, "channels")).toContain("sync_buf");
    cases[4]?.reset();
  });
});

const repoRoot = path.resolve(__dirname, "../..");

function librarySources(): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) found.push(full);
    }
  };
  walk(path.join(repoRoot, "lib"));
  return found;
}

describe("every sqlite handle is opened through the ownership policy", () => {
  it("has no database module that bypasses it", () => {
    const offenders = librarySources()
      .filter((file) => readFileSync(file, "utf8").includes("new Database("))
      .filter((file) => !readFileSync(file, "utf8").includes("schema-ownership"))
      .map((file) => path.relative(repoRoot, file));
    expect(offenders).toEqual([]);
  });

  it("has the host entry decline before it can open anything", () => {
    const source = readFileSync(path.join(repoRoot, "lib/server/agent-host/main.ts"), "utf8");
    const declineAt = source.indexOf("declineSchemaOwnership();");
    expect(declineAt).toBeGreaterThan(0);
    expect(declineAt).toBeLessThan(source.indexOf("createAgentHost("));
    expect(declineAt).toBeLessThan(source.indexOf("createHostSessionOpener("));
  });

  it("has the mother process claim at startup", () => {
    const startup = readFileSync(path.join(repoRoot, "lib/server/database-schema-startup.ts"), "utf8");
    expect(startup).toContain("claimSchemaOwnership();");
    const instrumentation = readFileSync(path.join(repoRoot, "instrumentation.ts"), "utf8");
    expect(instrumentation).toContain("@/lib/server/database-schema-startup");
  });
});
