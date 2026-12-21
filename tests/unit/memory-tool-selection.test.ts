import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSandbox, type Sandbox } from "./sandbox";
import { agentToolDenylist } from "@/lib/server/agent-tool-denylist";
import { loadMemoryPromptBlock } from "@/lib/server/memory-injection";
import { restrictSubagentTools, subagentChildSessionStartOptions } from "@/lib/server/subagent-restore";
import type { SubagentTaskConfigSnapshot } from "@/lib/shared/subagent";
import { serializeMemoryNote } from "@/lib/shared/memory-note";
import {
  buildToolChecklistRows,
  declarableToolNames,
  expandToolSelection,
  isToolChecklistRowChecked,
  mergeActiveToolNames,
  toggleSelectionEntry,
} from "@/lib/shared/tool-selection";

const CATALOG = [
  { name: "memory", description: "Manage cross-session memory", exposure: "deferred" },
  { name: "read", description: "Read a file" },
  { name: "bash", description: "Run a command" },
];

const ALL_NAMES = CATALOG.map((tool) => tool.name);

const rows = buildToolChecklistRows(CATALOG, (count) => `${count} tools`);

function rowOf(name: string) {
  const row = rows.find((entry) => entry.name === name);
  if (!row) throw new Error(`missing checklist row: ${name}`);
  return row;
}

function seedMemory(sandbox: Sandbox, titles: string[]): void {
  const dir = join(sandbox.dataDir, "memory", "notes");
  mkdirSync(dir, { recursive: true });
  for (const [index, title] of titles.entries()) {
    writeFileSync(
      join(dir, `note-${index + 1}.md`),
      serializeMemoryNote({
        title,
        summary: title,
        scope: "machine",
        state: "verified",
        checked: "2026-12-06",
        sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
        pinned: false,
        body: "",
      }),
      "utf8",
    );
  }
}

describe("a custom tool in the catalog", () => {
  it("lists memory under its own name with the description from its definition", () => {
    expect(rowOf("memory")).toEqual({
      key: "memory",
      name: "memory",
      group: null,
      memberCount: 0,
      description: "Manage cross-session memory",
    });
  });

  it("is not declarable because it is outside the always-on list", () => {
    expect(declarableToolNames(CATALOG)).toEqual(["read", "bash"]);
  });

  it("is never hard-excluded by the platform denylist", () => {
    expect(agentToolDenylist(process.platform)).not.toContain("memory");
  });
});

describe("memory in a tool selection", () => {
  it("is checked when the session runs all tools", () => {
    expect(isToolChecklistRowChecked(rowOf("memory"), new Set(ALL_NAMES), ALL_NAMES)).toBe(true);
  });

  it("unchecks and re-checks without touching the other tools", () => {
    const before = ["read", "bash"];

    const checked = toggleSelectionEntry(before, "memory", true, ALL_NAMES);
    expect(checked).toEqual(["read", "bash", "memory"]);
    expect(isToolChecklistRowChecked(rowOf("memory"), new Set(checked), ALL_NAMES)).toBe(true);

    const unchecked = toggleSelectionEntry(checked, "memory", false, ALL_NAMES);
    expect(unchecked).toEqual(before);
    expect(isToolChecklistRowChecked(rowOf("memory"), new Set(unchecked), ALL_NAMES)).toBe(false);
  });

  it("never declares memory even when the selection names it", () => {
    const declarable = new Set(declarableToolNames(CATALOG));
    const active = (expandToolSelection(["read", "bash"], ALL_NAMES) as string[]).filter((name) =>
      declarable.has(name),
    );

    expect(active).toEqual(["read", "bash"]);
    expect(
      (expandToolSelection(["read", "memory"], ALL_NAMES) as string[]).filter((name) => declarable.has(name)),
    ).toEqual(["read"]);
  });
});

describe("memory in a unified tool set", () => {
  it("injects the memory block regardless of the declared tool selection", () => {
    const sandbox = createSandbox("pi-work-memory-selection-");
    seedMemory(sandbox, ["用户偏好中文"]);

    const block = loadMemoryPromptBlock(true, "/work/plain");
    expect(block).toContain("- 用户偏好中文 — 用户偏好中文 (machine, 2026-12-06)");
  });

  it("stays out of the declared set even when a selection names it", () => {
    expect(mergeActiveToolNames(["read", "memory"], CATALOG, [])).toEqual(["read"]);
  });

  it("stays active once it was loaded on demand", () => {
    expect(mergeActiveToolNames(["read"], CATALOG, ["read", "memory"])).toEqual(["read", "memory"]);
  });
});

describe("memory in a subagent profile tool set", () => {
  const config: SubagentTaskConfigSnapshot = {
    subagentName: "implementer",
    cwd: "/tmp/project",
    model: { provider: "anthropic", modelId: "claude" },
    thinkingLevel: "off",
    sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    tools: ["read", "memory"],
    systemPrompt: { kind: "prefix", text: "You are a subagent." },
    timeoutMs: 60_000,
  };

  it("survives the narrowing that only strips the subagent tool itself", () => {
    expect(restrictSubagentTools(["read", "memory", "subagent"])).toEqual(["read", "memory"]);
  });

  it("reaches the child session as an allowed tool", () => {
    expect(subagentChildSessionStartOptions(config, "parent-session-0001").allowedToolNames).toEqual([
      "read",
      "memory",
    ]);
  });
});
