import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  detectSystemPromptChange,
  forgetSystemPromptChangeBaseline,
} from "@/lib/server/system-prompt/change-detection";
import { renderRequestSystemPrompt, type SystemPromptRequestSnapshot } from "@/lib/server/system-prompt/request";
import type { SystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import { sandboxPolicyIn } from "./system-prompt-context";

type PromptFixture = Partial<
  Pick<SystemPromptRequestSnapshot, "toolNames" | "sandboxPolicy" | "memoryBlock" | "visualReplies" | "language">
> & {
  channel?: "default" | "prefix" | "override";
  overrideText?: string;
  prefix?: string;
  appendBase?: string[];
};

function fixture(overrides: PromptFixture = {}): PromptFixture {
  return {
    channel: "default",
    toolNames: [],
    sandboxPolicy: sandboxPolicyIn("read-only"),
    memoryBlock: null,
    visualReplies: false,
    language: "en",
    ...overrides,
  };
}

function runDetection(
  sessionId: string,
  input: PromptFixture,
  options: { hasExistingEntry?: boolean; historicalPrompt?: string | null } = {},
): SystemPromptChangeEntryData | null {
  const rendered = renderRequestSystemPrompt(
    {
      channel: input.channel ?? "default",
      prefix: input.prefix ?? null,
      overrideText: input.overrideText ?? null,
    },
    {
      cwd: "/work/project",
      toolNames: input.toolNames ?? [],
      skills: [],
      contextFiles: [],
      sandboxPolicy: input.sandboxPolicy ?? sandboxPolicyIn("read-only"),
      memoryBlock: input.memoryBlock ?? null,
      visualReplies: input.visualReplies ?? false,
      language: input.language ?? "en",
      piDocsEnabled: true,
      appendBase: input.appendBase ?? [],
    },
  );
  return detectSystemPromptChange({
    sessionId,
    channel: input.channel ?? "default",
    language: input.language ?? "en",
    finalSystemPrompt: rendered.text,
    structured: rendered.segments,
    hasExistingEntry: () => options.hasExistingEntry ?? false,
    historicalPrompt: () => options.historicalPrompt ?? null,
  });
}

describe("system prompt change detection: first inject, silence and diff", () => {
  it("emits an initial entry listing every segment name and the channel", () => {
    const sessionId = randomUUID();
    const context = fixture();

    const entry = runDetection(sessionId, context);

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(true);
    expect(entry!.channel).toBe("default");
    expect(entry!.segments.map((segment) => segment.id)).toEqual([
      "base",
      "available-tools",
      "guidelines",
      "pi-docs",
      "role",
      "sandbox",
      "cwd",
    ]);
    expect(entry!.segments.every((segment) => segment.status === "added")).toBe(true);
    expect(entry!.segments.find((segment) => segment.id === "role")).toMatchObject({
      labelKey: "Role",
      mono: false,
    });
    expect(entry!.systemPrompt).toContain("You are a coding assistant running inside pi");
    expect(entry!.segments.find((segment) => segment.id === "sandbox")).toMatchObject({
      labelKey: "Sandbox",
      mono: false,
    });
    expect(entry!.batchTexts?.sandbox).toContain("Sandbox mode: read-only");
    expect(entry!.batchTexts?.role).toContain("Your name is Pi");

    expect(runDetection(sessionId, context)).toBeNull();
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports only the sandbox segment when the sandbox tier switches", () => {
    const sessionId = randomUUID();

    runDetection(sessionId, fixture());
    const entry = runDetection(sessionId, fixture({ sandboxPolicy: sandboxPolicyIn("full-access") }));

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
    expect(Object.keys(entry!.batchTexts ?? {})).toEqual(["sandbox"]);
    expect(entry!.batchTexts?.sandbox).toContain("Sandbox mode: full-access");
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports the memory digest as its own segment when it appears and disappears", () => {
    const sessionId = randomUUID();
    const MEMORY = "<memory>\nMEMORY DIGEST\n</memory>";

    runDetection(sessionId, fixture());
    const appeared = runDetection(sessionId, fixture({ memoryBlock: MEMORY }));
    expect(appeared!.segments).toEqual([{ id: "memory", labelKey: "Memory", mono: false, status: "added" }]);

    const removed = runDetection(sessionId, fixture({ memoryBlock: null }));
    expect(removed!.segments).toEqual([{ id: "memory", labelKey: "Memory", mono: false, status: "removed" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports no change when on-demand tools are loaded or unloaded", () => {
    const sessionId = randomUUID();
    const base = runDetection(sessionId, fixture({ toolNames: ["bash", "read"] }));
    expect(base?.segments.map((segment) => segment.id)).toContain("available-tools");

    expect(runDetection(sessionId, fixture({ toolNames: ["bash", "read", "web_search", "pi_work_ui"] }))).toBeNull();
    expect(runDetection(sessionId, fixture({ toolNames: ["bash", "read", "mcp__notes__create"] }))).toBeNull();
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports a tool set change only on the tools segment", () => {
    const sessionId = randomUUID();
    const base = runDetection(sessionId, fixture({ toolNames: ["ask_user_questions"] }));
    expect(base?.segments.map((segment) => segment.id)).toContain("available-tools");
    expect(base?.segments.map((segment) => segment.id)).not.toContain("session-tools");

    const next = runDetection(sessionId, fixture({ toolNames: [] }));

    expect(next!.segments).toEqual([
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "updated" },
    ]);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("detects a language switch as a change to the translated prompt", () => {
    const sessionId = randomUUID();

    runDetection(sessionId, fixture({ language: "en" }));
    const entry = runDetection(sessionId, fixture({ language: "zh" }));

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments.map((segment) => segment.id)).toContain("role");
    expect(entry!.segments.map((segment) => segment.id)).toContain("sandbox");

    const firstZh = randomUUID();
    const initialZh = runDetection(firstZh, fixture({ language: "zh" }));
    expect(initialZh!.segments.map((segment) => segment.id)).toContain("role");
    expect(initialZh!.segments.map((segment) => segment.id)).toContain("sandbox");
    forgetSystemPromptChangeBaseline(sessionId);
    forgetSystemPromptChangeBaseline(firstZh);
  });
});

describe("system prompt change detection: prefix and override channels", () => {
  it("lists segment names for the prefix channel with its channel information", () => {
    const sessionId = randomUUID();

    const entry = runDetection(sessionId, fixture({ channel: "prefix", prefix: "PREFIX LINE" }));

    expect(entry!.channel).toBe("prefix");
    expect(entry!.segments.map((segment) => segment.id)).toContain("prefix");
    expect(entry!.segments.map((segment) => segment.id)).toContain("role");
    expect(entry!.segments.map((segment) => segment.id)).toContain("sandbox");
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports override as its own segment plus the pi-work segments reassembled after it", () => {
    const sessionId = randomUUID();

    const entry = runDetection(sessionId, fixture({ channel: "override", overrideText: "USER OVERRIDE BODY" }));

    expect(entry!.channel).toBe("override");
    expect(entry!.segments.map((segment) => segment.id)).toEqual(["role", "override", "sandbox"]);
    expect(entry!.segments.find((segment) => segment.id === "override")).toMatchObject({
      labelKey: "Override content",
      mono: false,
    });

    const changed = runDetection(sessionId, fixture({ channel: "override", overrideText: "ANOTHER OVERRIDE BODY" }));
    expect(changed!.initial).toBe(false);
    expect(changed!.segments).toEqual([
      { id: "override", labelKey: "Override content", mono: false, status: "updated" },
    ]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});

describe("system prompt change detection: old sessions from before the prompt takeover", () => {
  const OLD_PROMPT = [
    "<tools>\n- read: Old read snippet\n</tools>",
    "<addendum>\nOLD ADDENDUM\n</addendum>",
    "<cwd>\n/old/place\n</cwd>",
  ].join("\n\n");

  const LEGACY_BLOCKS_PROMPT = [
    "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.",
    "<tools>\n- read: Read file contents\n</tools>",
    "<rules>\n- Use read to examine files instead of cat or sed.\n- Be concise in your responses\n- Show file paths clearly when working with files\n</rules>",
    [
      "<addendum>",
      "Role:",
      "- Your name is Pi.",
      "",
      "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.",
      "",
      "## Tool ask_user_questions guidelines",
      "- Use ask_user_questions when you need a decision from the user before continuing.",
      "",
      "## Visual replies (pi_work_ui)",
      "",
      "- When a real answer fits a chart, a table of numbers or a card, call the `pi_work_ui` tool instead of writing markup into the reply; plain conversation stays plain text.",
      "</addendum>",
    ].join("\n"),
    "<cwd>\n/work/project\n</cwd>",
  ].join("\n\n");

  it("reports a truthful update block against the prompt the old session was running", () => {
    const sessionId = randomUUID();

    const entry = runDetection(sessionId, fixture({ toolNames: ["read"] }), { historicalPrompt: OLD_PROMPT });

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.channel).toBe("default");
    expect(entry!.segments).toEqual([
      { id: "base", labelKey: "Pi base prompt", mono: false, status: "added" },
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "updated" },
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "added" },
      { id: "pi-docs", labelKey: "Pi documentation", mono: false, status: "added" },
      { id: "role", labelKey: "Role", mono: false, status: "added" },
      { id: "sandbox", labelKey: "Sandbox", mono: false, status: "added" },
      { id: "cwd", labelKey: "Current working directory", mono: false, status: "updated" },
      { id: "append", labelKey: "Append", mono: false, status: "removed" },
    ]);
    expect(entry!.systemPrompt).toContain("You are a coding assistant running inside pi");
    expect(runDetection(sessionId, fixture({ toolNames: ["read"] }))).toBeNull();
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports the legacy session-tools and visual-replies blocks as removed on first projection", () => {
    const sessionId = randomUUID();

    const entry = runDetection(sessionId, fixture({ toolNames: ["read"] }), {
      historicalPrompt: LEGACY_BLOCKS_PROMPT,
    });

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments).toEqual([
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "updated" },
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "updated" },
      { id: "pi-docs", labelKey: "Pi documentation", mono: false, status: "added" },
      { id: "role", labelKey: "Role", mono: false, status: "added" },
      { id: "sandbox", labelKey: "Sandbox", mono: false, status: "added" },
      { id: "append", labelKey: "Append", mono: false, status: "removed" },
      { id: "session-tools", labelKey: "Session tools", mono: false, status: "removed" },
      { id: "visual-replies", labelKey: "Interface cards", mono: false, status: "removed" },
    ]);
    expect(entry!.batchTexts?.["session-tools"]).toContain("## Tool ask_user_questions guidelines");
    expect(entry!.batchTexts?.["visual-replies"]).toContain("## Visual replies (pi_work_ui)");
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("falls back to the initial block when a restored session has no historical prompt", () => {
    const sessionId = randomUUID();

    const entry = runDetection(sessionId, fixture(), { historicalPrompt: "" });

    expect(entry!.initial).toBe(true);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("keeps the silent baseline rebuild when history already holds a block", () => {
    const sessionId = randomUUID();

    expect(runDetection(sessionId, fixture(), { hasExistingEntry: true, historicalPrompt: OLD_PROMPT })).toBeNull();

    const next = runDetection(sessionId, fixture({ sandboxPolicy: sandboxPolicyIn("full-access") }));
    expect(next!.initial).toBe(false);
    expect(next!.segments).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});

describe("system prompt change detection: reloading a session", () => {
  it("rebuilds the baseline silently when the session already has change entries", () => {
    const sessionId = randomUUID();

    const first = runDetection(sessionId, fixture(), { hasExistingEntry: true });
    expect(first).toBeNull();

    const entry = runDetection(sessionId, fixture({ sandboxPolicy: sandboxPolicyIn("full-access") }));

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});
