import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSandbox, type Sandbox } from "./sandbox";
import {
  composeAppendSystemPrompt,
  composeOverrideSystemPrompt,
  PI_WORK_ROLE_PROMPT_BLOCK,
} from "@/lib/server/web-tool-guidance";
import { loadMemoryPromptBlock, resolveMemoryInjectionForSession } from "@/lib/server/memory-injection";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { readMemoryCwdOverrides, writeMemoryCwdEnabled } from "@/lib/server/memory-cwd-store";
import {
  MEMORY_DIGEST_BUDGET,
  MEMORY_DIGEST_HEADING,
  renderMemoryEmptyState,
  renderMemoryNoteGuidance,
  serializeMemoryNote,
  type MemoryNoteDraft,
} from "@/lib/shared/memory-note";

function notesDir(sandbox: Sandbox): string {
  return join(sandbox.dataDir, "memory", "notes");
}

function seedNote(sandbox: Sandbox, file: string, overrides: Partial<MemoryNoteDraft> = {}): void {
  const dir = notesDir(sandbox);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, file),
    serializeMemoryNote({
      title: "内存是唯一瓶颈",
      summary: "8G 内存，重活先看内存再动手",
      scope: "machine",
      state: "verified",
      checked: "2026-12-06",
      sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
      pinned: false,
      body: "本机只有 8G 内存。",
      ...overrides,
    }),
    "utf8",
  );
}

function seedArchive(sandbox: Sandbox, file: string, overrides: Partial<MemoryNoteDraft> = {}): void {
  const dir = join(notesDir(sandbox), "_archive");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, file),
    serializeMemoryNote({
      title: "作废的判断",
      summary: "早就被推翻了",
      scope: "machine",
      state: "refuted",
      checked: "2025-01-01",
      sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
      pinned: false,
      body: "",
      ...overrides,
    }),
    "utf8",
  );
}

function expectedGuidance(sandbox: Sandbox): string {
  return renderMemoryNoteGuidance(notesDir(sandbox));
}

describe("memory injection: prompt placement", () => {
  it("appends the memory block after user content in default mode", () => {
    const result = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: ["APPEND_SYSTEM user content"],
      sessionBlocks: ["SESSION block"],
      webBlocks: ["WEB block"],
      memoryBlock: "MEMORY block",
    });

    expect(result).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "APPEND_SYSTEM user content", "SESSION block", "WEB block", "MEMORY block"]);
  });

  it("appends the memory block in prefix mode even though session blocks are dropped", () => {
    const result = composeAppendSystemPrompt({
      mode: "prefix",
      baseAppend: [],
      sessionBlocks: ["SESSION block"],
      webBlocks: ["WEB block"],
      memoryBlock: "MEMORY block",
    });

    expect(result).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "WEB block", "MEMORY block"]);
  });

  it("appends the memory block after the user override text in override mode", () => {
    expect(composeOverrideSystemPrompt("USER OVERRIDE", ["WEB block"], "MEMORY block")).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\nWEB block\n\nMEMORY block`,
    );
    expect(composeOverrideSystemPrompt("USER OVERRIDE", [], "MEMORY block")).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\nMEMORY block`,
    );
  });

  it("leaves composed prompts untouched when there is no memory block", () => {
    expect(
      composeAppendSystemPrompt({
        mode: "default",
        baseAppend: ["APPEND"],
        sessionBlocks: [],
        webBlocks: ["WEB"],
        memoryBlock: null,
      }),
    ).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "APPEND", "WEB"]);
    expect(composeOverrideSystemPrompt("USER OVERRIDE", [])).toBe(`${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE`);
  });
});

describe("memory injection: digest contents", () => {
  it("injects guidance plus one digest line per note", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "bottleneck.md");

    const block = loadMemoryPromptBlock(true, "/work/plain")!;

    expect(block).toContain(expectedGuidance(sandbox));
    expect(block).toContain(MEMORY_DIGEST_HEADING);
    expect(block).toContain("- 内存是唯一瓶颈 — 8G 内存，重活先看内存再动手 (machine, 2026-12-06)");
    expect(block.indexOf(expectedGuidance(sandbox))).toBeLessThan(block.indexOf(MEMORY_DIGEST_HEADING));
    expect(block).not.toContain("本机只有 8G 内存。");
  });

  it("injects the empty-state guidance when no note exists and creates nothing", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");

    const block = loadMemoryPromptBlock(true, "/work/plain");

    expect(block).toContain(expectedGuidance(sandbox));
    expect(block).toContain(renderMemoryEmptyState());
    expect(block).not.toContain(MEMORY_DIGEST_HEADING);
  });

  it("shows an unverified note as pending verification", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "guess.md", { sources: [], state: "verified", checked: null });

    const block = loadMemoryPromptBlock(true, "/work/plain")!;

    expect(block).toContain("unchecked");
    expect(block).not.toContain("2026-12-06");
  });

  it("keeps the digest labels in the prompt language", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "guess.md", { sources: [], state: "unverified", checked: null });

    const block = loadMemoryPromptBlock(true, "/work/plain")!;
    const chinese = translateSystemPrompt(block, "zh");
    const english = translateSystemPrompt(block, "en");

    expect(block).toContain("(machine, unchecked)");
    expect(chinese).toContain("待核实");
    expect(chinese).not.toContain("unchecked");
    expect(english).toBe(block);
  });

  it("skips a corrupt note and still injects the rest", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "bottleneck.md");
    writeFileSync(join(notesDir(sandbox), "broken.md"), "没有 frontmatter 的笔记", "utf8");

    const block = loadMemoryPromptBlock(true, "/work/plain");

    expect(block).toContain("内存是唯一瓶颈");
    expect(block).not.toContain("没有 frontmatter 的笔记");
  });

  it("injects nothing when the switch is off, even with notes on disk", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "bottleneck.md");

    expect(loadMemoryPromptBlock(false, "/work/plain")).toBeNull();
  });

  it("keeps the block captured at session creation unchanged when notes change later", () => {
    const sandbox = createSandbox("pi-work-memory-injection-");
    seedNote(sandbox, "bottleneck.md", { title: "旧标题" });

    const captured = loadMemoryPromptBlock(true, "/work/plain")!;
    seedNote(sandbox, "bottleneck.md", { title: "新标题" });
    const composed = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: [],
      sessionBlocks: [],
      webBlocks: [],
      memoryBlock: captured,
    });

    expect(loadMemoryPromptBlock(true, "/work/plain")).toContain("新标题");
    expect(composed.join("\n")).toContain("旧标题");
    expect(composed.join("\n")).not.toContain("新标题");
  });
});

describe("memory injection: scope filtering", () => {
  it("shows user and machine notes everywhere and cwd notes only in their own directory", () => {
    const sandbox = createSandbox("pi-work-memory-scope-");
    seedNote(sandbox, "machine.md", { title: "机器范围笔记", scope: "machine" });
    seedNote(sandbox, "user.md", { title: "用户范围笔记", scope: "user" });
    seedNote(sandbox, "project.md", { title: "别的项目笔记", scope: "cwd:/work/other" });

    const elsewhere = loadMemoryPromptBlock(true, "/work/plain")!;
    const inProject = loadMemoryPromptBlock(true, "/work/other")!;

    expect(elsewhere).toContain("机器范围笔记");
    expect(elsewhere).toContain("用户范围笔记");
    expect(elsewhere).not.toContain("别的项目笔记");
    expect(inProject).toContain("别的项目笔记");
  });

  it("never shows archived notes", () => {
    const sandbox = createSandbox("pi-work-memory-scope-");
    seedNote(sandbox, "bottleneck.md");
    seedArchive(sandbox, "refuted.md");

    const block = loadMemoryPromptBlock(true, "/work/plain")!;

    expect(block).toContain("内存是唯一瓶颈");
    expect(block).not.toContain("作废的判断");
  });
});

describe("memory injection: budget", () => {
  it("truncates at 4000 characters and states how many notes were left out", () => {
    const sandbox = createSandbox("pi-work-memory-budget-");
    for (let index = 0; index < 400; index += 1) {
      seedNote(sandbox, `note-${String(index).padStart(3, "0")}.md`, {
        title: "标题".repeat(15),
        summary: "摘要".repeat(20),
      });
    }

    const block = loadMemoryPromptBlock(true, "/work/plain")!;
    const digest = block.slice(block.indexOf(MEMORY_DIGEST_HEADING) + MEMORY_DIGEST_HEADING.length).trim();

    expect(digest.length).toBeLessThanOrEqual(MEMORY_DIGEST_BUDGET);
    expect(digest).toMatch(/Notes not listed: \d+/);
  });
});

describe("memory injection: cwd switch decides at session start", () => {
  it("injects when the global switch is on and the cwd is unrecorded", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md", { title: "机器范围笔记" });

    const session = resolveMemoryInjectionForSession("/work/plain", true);

    expect(session.enabled).toBe(true);
    expect(session.block).toContain("机器范围笔记");
  });

  it("injects nothing for a cwd recorded off and leaves the notes untouched", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md");
    writeMemoryCwdEnabled("/work/secret", false);

    const session = resolveMemoryInjectionForSession("/work/secret", true);

    expect(session).toMatchObject({ enabled: false, block: null });
    expect(readFileSync(join(notesDir(sandbox), "bottleneck.md"), "utf8")).toContain("内存是唯一瓶颈");
    expect(readMemoryCwdOverrides()).toEqual({ "/work/secret": false });
  });

  it("injects nothing anywhere while the global switch is off", () => {
    createSandbox("pi-work-memory-cwd-session-");

    expect(resolveMemoryInjectionForSession("/work/plain", false)).toMatchObject({ enabled: false, block: null });
  });

  it("cwd off overrides the global switch being on", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md");
    writeMemoryCwdEnabled("/work/secret", false);

    expect(resolveMemoryInjectionForSession("/work/secret", true).enabled).toBe(false);
    expect(resolveMemoryInjectionForSession("/work/plain", true).enabled).toBe(true);
  });

  it("restores injection for the next session after turning the cwd back on", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md", { title: "机器范围笔记" });
    writeMemoryCwdEnabled("/work/secret", false);

    expect(resolveMemoryInjectionForSession("/work/secret", true).enabled).toBe(false);

    writeMemoryCwdEnabled("/work/secret", true);

    const session = resolveMemoryInjectionForSession("/work/secret", true);
    expect(session.enabled).toBe(true);
    expect(session.block).toContain("机器范围笔记");
  });

  it("keeps memory off when the cwd override file is corrupt", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md");
    writeFileSync(join(sandbox.dataDir, "memory-cwd.json"), "{ not json", "utf8");

    expect(resolveMemoryInjectionForSession("/work/plain", true)).toMatchObject({ enabled: false, block: null });
    expect(loadMemoryPromptBlock(true, "/work/plain")).toContain("内存是唯一瓶颈");
  });

  it("keeps a session created before the switch changed on its captured block", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md", { title: "旧标题" });

    const existing = resolveMemoryInjectionForSession("/work/plain", true);
    const composed = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: [],
      sessionBlocks: [],
      webBlocks: [],
      memoryBlock: existing.block,
    });

    writeMemoryCwdEnabled("/work/plain", false);

    expect(resolveMemoryInjectionForSession("/work/plain", true)).toMatchObject({ enabled: false, block: null });
    expect(composed.join("\n")).toContain("旧标题");
  });
});
