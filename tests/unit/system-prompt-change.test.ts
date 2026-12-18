import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  detectSystemPromptChange,
  forgetSystemPromptChangeBaseline,
} from "@/lib/server/system-prompt/change-detection";
import { assembleSystemPromptSegments, renderOverrideSystemPrompt } from "@/lib/server/system-prompt/segments";
import { translateSystemPrompt } from "@/lib/server/system-prompt-i18n";
import type { SystemPromptSessionContext } from "@/lib/server/system-prompt/segments";
import type { SystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import { hasTools, promptContext, sandboxPolicyIn } from "./system-prompt-context";

const PREAMBLE =
  "You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.";
const TOOLS = `<tools>\n- read: Read file contents\n</tools>`;
const RULES = `<rules>\n- Be concise in your responses\n</rules>`;
const DOCS = `<docs>\nPi documentation body\n</docs>`;
const CWD = `<cwd>\n/work/project\n</cwd>`;
const MEMORY = `<memory>\nMEMORY DIGEST\n</memory>`;

function defaultPrompt(context: SystemPromptSessionContext, baseAppend: string[]): string {
  const addendum = assembleSystemPromptSegments({ ...context, baseAppend, force: false })
    .map((segment) => segment.text)
    .join("\n\n");
  return [PREAMBLE, TOOLS, RULES, DOCS, `<addendum>\n${addendum}\n</addendum>`, CWD].join("\n\n");
}

function runDetection(
  sessionId: string,
  context: SystemPromptSessionContext,
  options: { baseAppend?: string[]; prefix?: string; language?: "en" | "zh"; hasExistingEntry?: boolean } = {},
): SystemPromptChangeEntryData | null {
  const language = options.language ?? "en";
  const baseAppend = options.baseAppend ?? [];
  const raw =
    context.channel === "override"
      ? renderOverrideSystemPrompt(context)
      : options.prefix
        ? `${options.prefix}\n\n${defaultPrompt(context, baseAppend)}`
        : defaultPrompt(context, baseAppend);
  const structuredSegments = assembleSystemPromptSegments({
    ...context,
    baseAppend: context.channel === "override" ? [] : baseAppend,
    force: context.channel === "override",
  });
  return detectSystemPromptChange({
    sessionId,
    channel: context.channel,
    language,
    finalSystemPrompt: translateSystemPrompt(raw, language),
    structured: structuredSegments,
    hasExistingEntry: () => options.hasExistingEntry ?? false,
  });
}

describe("system prompt change detection: first inject, silence and diff", () => {
  it("emits an initial entry listing every segment name and the channel", () => {
    const sessionId = randomUUID();
    const context = promptContext();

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
    expect(entry!.systemPrompt).toContain("You are an expert coding assistant");
    expect(entry!.segments.find((segment) => segment.id === "sandbox")).toMatchObject({
      labelKey: "Sandbox",
      mono: false,
    });

    expect(runDetection(sessionId, context)).toBeNull();
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports only the sandbox segment when the sandbox tier switches", () => {
    const sessionId = randomUUID();

    runDetection(sessionId, promptContext());
    const entry = runDetection(sessionId, promptContext({ sandboxPolicy: sandboxPolicyIn("full-access") }));

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports the memory digest as its own segment when it appears and disappears", () => {
    const sessionId = randomUUID();

    runDetection(sessionId, promptContext());
    const appeared = runDetection(sessionId, promptContext({ memoryBlock: MEMORY }));
    expect(appeared!.segments).toEqual([{ id: "memory", labelKey: "Memory", mono: false, status: "added" }]);

    const removed = runDetection(sessionId, promptContext({ memoryBlock: null }));
    expect(removed!.segments).toEqual([{ id: "memory", labelKey: "Memory", mono: false, status: "removed" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports a tool set change on the tools segment", () => {
    const sessionId = randomUUID();
    const base = runDetection(sessionId, promptContext({ sessionHasTool: hasTools(["ask_user_questions"]) }));
    expect(base?.segments.map((segment) => segment.id)).toContain("session-tools");

    const next = runDetection(sessionId, promptContext({ sessionHasTool: hasTools([]) }));

    expect(next!.segments).toEqual([
      { id: "session-tools", labelKey: "Session tools", mono: false, status: "removed" },
    ]);
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("detects a language switch as a change to the translated prompt", () => {
    const sessionId = randomUUID();
    const context = promptContext();

    runDetection(sessionId, context, { language: "en" });
    const entry = runDetection(sessionId, context, { language: "zh" });

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments.map((segment) => segment.id)).toContain("role");
    expect(entry!.segments.map((segment) => segment.id)).toContain("sandbox");

    const firstZh = randomUUID();
    const initialZh = runDetection(firstZh, context, { language: "zh" });
    expect(initialZh!.segments.map((segment) => segment.id)).toContain("role");
    expect(initialZh!.segments.map((segment) => segment.id)).toContain("sandbox");
    forgetSystemPromptChangeBaseline(sessionId);
    forgetSystemPromptChangeBaseline(firstZh);
  });
});

describe("system prompt change detection: prefix and override channels", () => {
  it("lists segment names for the prefix channel with its channel information", () => {
    const sessionId = randomUUID();
    const context = promptContext({ channel: "prefix" });

    const entry = runDetection(sessionId, context, { prefix: "PREFIX LINE" });

    expect(entry!.channel).toBe("prefix");
    expect(entry!.segments.map((segment) => segment.id)).toContain("role");
    expect(entry!.segments.map((segment) => segment.id)).toContain("sandbox");
    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("reports override as its own segment plus the pi-work segments reassembled after it", () => {
    const sessionId = randomUUID();
    const context = promptContext({ channel: "override", overrideText: "USER OVERRIDE BODY" });

    const entry = runDetection(sessionId, context);

    expect(entry!.channel).toBe("override");
    expect(entry!.segments.map((segment) => segment.id)).toEqual(["role", "override", "sandbox"]);
    expect(entry!.segments.find((segment) => segment.id === "override")).toMatchObject({
      labelKey: "Override content",
      mono: false,
    });

    const changed = runDetection(
      sessionId,
      promptContext({ channel: "override", overrideText: "ANOTHER OVERRIDE BODY" }),
    );
    expect(changed!.initial).toBe(false);
    expect(changed!.segments).toEqual([
      { id: "override", labelKey: "Override content", mono: false, status: "updated" },
    ]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});

describe("system prompt change detection: reloading a session", () => {
  it("rebuilds the baseline silently when the session already has change entries", () => {
    const sessionId = randomUUID();

    const first = runDetection(sessionId, promptContext(), { hasExistingEntry: true });
    expect(first).toBeNull();

    const entry = runDetection(sessionId, promptContext({ sandboxPolicy: sandboxPolicyIn("full-access") }));

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments).toEqual([{ id: "sandbox", labelKey: "Sandbox", mono: false, status: "updated" }]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});
