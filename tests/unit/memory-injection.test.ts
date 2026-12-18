import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSandbox, type Sandbox } from "./sandbox";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { loadMemoryPromptBlock, resolveMemoryInjectionForSession } from "@/lib/server/memory-injection";
import { READ_ONLY_SANDBOX, sandboxPolicyIn } from "./system-prompt-context";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import { writeMemoryCwdEnabled } from "@/lib/server/memory-cwd-store";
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

function memoryPrompt(
  memoryBlock: string | null,
  channel: "default" | "prefix" | "override" = "default",
  options: { overrideText?: string; appendBase?: string[] } = {},
) {
  return renderRequestSystemPrompt(
    {
      channel,
      overrideText: channel === "override" ? (options.overrideText ?? "USER OVERRIDE") : null,
    },
    {
      cwd: "/work/project",
      toolNames: [],
      sandboxPolicy: sandboxPolicyIn("read-only"),
      memoryBlock,
      visualReplies: false,
      language: "en",
      piDocsEnabled: false,
      appendBase: options.appendBase ?? [],
    },
  );
}

function addendum(result: ReturnType<typeof memoryPrompt>) {
  return result.segments
    .filter((segment) =>
      ["role", "override", "append-system", "sandbox", "session-tools", "memory", "visual-replies"].includes(
        segment.id,
      ),
    )
    .map((segment) => ({ id: segment.id, text: segment.text }));
}

describe("memory injection: prompt placement", () => {
  it("appends the memory block after user content in default mode", () => {
    expect(addendum(memoryPrompt("MEMORY block", "default", { appendBase: ["APPEND_SYSTEM user content"] }))).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "APPEND_SYSTEM user content" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "MEMORY block" },
    ]);
  });

  it("appends the memory block in prefix mode even though session blocks are dropped", () => {
    expect(addendum(memoryPrompt("MEMORY block", "prefix"))).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
      { id: "memory", text: "MEMORY block" },
    ]);
  });

  it("appends the memory block after the user override text in override mode", () => {
    expect(memoryPrompt("MEMORY block", "override").text).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\n${READ_ONLY_SANDBOX}\n\nMEMORY block`,
    );
    expect(memoryPrompt(null, "override").text).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\n${READ_ONLY_SANDBOX}`,
    );
  });

  it("leaves composed prompts untouched when there is no memory block", () => {
    expect(addendum(memoryPrompt(null, "default", { appendBase: ["APPEND"] }))).toEqual([
      { id: "role", text: PI_WORK_ROLE_PROMPT_BLOCK },
      { id: "append-system", text: "APPEND" },
      { id: "sandbox", text: READ_ONLY_SANDBOX },
    ]);
    expect(memoryPrompt(null, "override").text).toBe(
      `${PI_WORK_ROLE_PROMPT_BLOCK}\n\nUSER OVERRIDE\n\n${READ_ONLY_SANDBOX}`,
    );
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
    const composed = memoryPrompt(captured).text;

    expect(loadMemoryPromptBlock(true, "/work/plain")).toContain("新标题");
    expect(composed).toContain("旧标题");
    expect(composed).not.toContain("新标题");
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
  it("injects nothing for a cwd never turned on, even with notes on disk", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md");

    expect(resolveMemoryInjectionForSession("/work/plain", true)).toMatchObject({
      enabled: false,
      block: null,
    });
    expect(readFileSync(join(notesDir(sandbox), "bottleneck.md"), "utf8")).toContain("内存是唯一瓶颈");
  });

  it("injects for a cwd explicitly turned on", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md", { title: "机器范围笔记" });
    writeMemoryCwdEnabled("/work/chosen", true);

    const session = resolveMemoryInjectionForSession("/work/chosen", true);

    expect(session.enabled).toBe(true);
    expect(session.block).toContain("机器范围笔记");
    expect(resolveMemoryInjectionForSession("/work/plain", true).enabled).toBe(false);
  });

  it("injects nothing anywhere while the global switch is off", () => {
    createSandbox("pi-work-memory-cwd-session-");

    expect(resolveMemoryInjectionForSession("/work/plain", false)).toMatchObject({ enabled: false, block: null });
  });

  it("keeps a cwd on record dark while the global switch is off", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md");
    writeMemoryCwdEnabled("/work/chosen", true);

    expect(resolveMemoryInjectionForSession("/work/chosen", false).enabled).toBe(false);
  });

  it("stops injecting for the next session after turning the cwd back off", () => {
    const sandbox = createSandbox("pi-work-memory-cwd-session-");
    seedNote(sandbox, "bottleneck.md", { title: "机器范围笔记" });
    writeMemoryCwdEnabled("/work/chosen", true);

    const session = resolveMemoryInjectionForSession("/work/chosen", true);
    expect(session.enabled).toBe(true);
    expect(session.block).toContain("机器范围笔记");

    writeMemoryCwdEnabled("/work/chosen", false);

    expect(resolveMemoryInjectionForSession("/work/chosen", true)).toMatchObject({
      enabled: false,
      block: null,
    });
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
    writeMemoryCwdEnabled("/work/chosen", true);

    const existing = resolveMemoryInjectionForSession("/work/chosen", true);
    const composed = memoryPrompt(existing.block).text;

    writeMemoryCwdEnabled("/work/chosen", false);

    expect(resolveMemoryInjectionForSession("/work/chosen", true)).toMatchObject({ enabled: false, block: null });
    expect(composed).toContain("旧标题");
  });
});
