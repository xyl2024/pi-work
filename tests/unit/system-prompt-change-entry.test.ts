import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";

import {
  detectSystemPromptChange,
  forgetSystemPromptChangeBaseline,
} from "@/lib/server/system-prompt/change-detection";
import { getCurrentSystemPrompt, getCurrentTools, type Tool } from "@earendil-works/pi-ai";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import {
  activePathHasSystemPromptChangeEntry,
  buildSessionContext,
  persistedSystemPrompt,
} from "@/lib/server/sessions/reader";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
import { sandboxPolicyIn } from "./system-prompt-context";
import {
  SYSTEM_PROMPT_CHANGE_ENTRY_TYPE,
  buildSystemPromptChangeEntryData,
  isSystemPromptChangeEntryData,
  type SystemPromptChangeEntryData,
} from "@/lib/shared/system-prompt-change";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-prompt-change-"));
  created.push(root);
  return root;
}

function isChangeEntry(entry: unknown): boolean {
  const value = entry as { type?: string; customType?: string };
  return value.type === "custom" && value.customType === SYSTEM_PROMPT_CHANGE_ENTRY_TYPE;
}

const LEGACY_READ_TOOL: Tool = {
  name: "read",
  description: "Read a file",
  parameters: { type: "object", properties: {}, required: [] },
};

function writeLegacySession(): string {
  const dir = tempDir();
  const sm = SessionManager.create(dir, dir);
  sm.appendMessage({
    role: "system",
    content: "",
    sections: {
      preamble: "OLD PREAMBLE",
      tools: "<tools>\n- read: Old read snippet\n</tools>",
      addendum: "<addendum>\nOLD ADDENDUM\n</addendum>",
      cwd: "<cwd>\n/old/place\n</cwd>",
    },
    toolsAdded: [LEGACY_READ_TOOL],
    timestamp: 100,
  } as never);
  sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 200 } as never);
  sm.appendMessage({
    role: "assistant",
    content: [{ type: "text", text: "hello" }],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    stopReason: "stop",
    timestamp: 300,
  } as never);
  return sm.getSessionFile()!;
}

function migratedPrompt() {
  return renderRequestSystemPrompt(
    { channel: "default" },
    {
      cwd: "/work/project",
      toolNames: ["read"],
      skills: [],
      contextFiles: [],
      sandboxPolicy: sandboxPolicyIn("read-only"),
      memoryBlock: null,
      visualReplies: false,
      language: "en",
      piDocsEnabled: true,
      appendBase: [],
      hidePromptWhenNoTools: true,
    },
  );
}

function reloadDetection(
  sm: SessionManager,
  rendered: ReturnType<typeof migratedPrompt>,
  sessionId = sm.getSessionId(),
): SystemPromptChangeEntryData | null {
  const historical = persistedSystemPrompt(sm);
  return detectSystemPromptChange({
    sessionId,
    channel: "default",
    language: "en",
    finalSystemPrompt: rendered.text,
    structured: rendered.segments,
    hasExistingEntry: () => activePathHasSystemPromptChangeEntry(sm),
    historicalPrompt: () => historical,
  });
}

describe("system_prompt_change entry on disk", () => {
  it("writes a custom entry to the jsonl without adding to the model context", () => {
    const sm = SessionManager.create(tempDir(), tempDir());
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1700000000000 });
    const messagesBefore = sm.buildSessionContext().messages.length;
    const data = buildSystemPromptChangeEntryData(
      "default",
      true,
      [
        { id: "role", labelKey: "Role", mono: false, status: "added" },
        { id: "sandbox", labelKey: "Sandbox", mono: false, status: "added" },
      ],
      "You are a helpful agent.",
    );

    sm.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, data);

    const file = sm.getSessionFile();
    expect(file).toBeTruthy();
    const lines = readFileSync(file!, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type?: string; customType?: string; data?: unknown });
    const stored = lines.find((line) => line.type === "custom");
    expect(stored?.customType).toBe("system_prompt_change");
    expect(stored?.data).toEqual(data);

    const reopened = SessionManager.open(file!);
    const reloaded = reopened.getEntries().find(isChangeEntry) as { data?: unknown } | undefined;
    expect(isSystemPromptChangeEntryData(reloaded?.data)).toBe(true);
    expect(isSystemPromptChangeEntryData(data)).toBe(true);
    expect(reopened.buildSessionContext().messages.length).toBe(messagesBefore);
  });

  it("commits one initial entry, stays silent, then commits a diff entry through the pipeline", () => {
    const sm = SessionManager.create(tempDir(), tempDir());
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1700000000000 });
    const sessionId = sm.getSessionId();
    const entries: SystemPromptChangeEntryData[] = [];
    const prompt = `<tools>\n- read: Read\n</tools>\n\n<addendum>\n${PI_WORK_ROLE_PROMPT_BLOCK}\n</addendum>`;
    const structured = [{ id: "role" as const, labelKey: "Role", mono: false, text: PI_WORK_ROLE_PROMPT_BLOCK }];

    const run = (systemPrompt: string) => {
      const entry = detectSystemPromptChange({
        sessionId,
        channel: "default",
        language: "en",
        finalSystemPrompt: systemPrompt,
        structured,
        hasExistingEntry: () => sm.getEntries().some(isChangeEntry),
      });
      if (!entry) return;
      entries.push(entry);
      sm.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, entry);
    };

    run(prompt);
    run(prompt);
    run(prompt.replace("- read: Read", "- read: Read\n- bash: Run"));

    expect(entries).toHaveLength(2);
    expect(entries[0].initial).toBe(true);
    expect(entries[1].initial).toBe(false);
    expect(entries[1].segments).toEqual([
      { id: "available-tools", labelKey: "Available tools", mono: false, status: "updated" },
    ]);

    const reopened = SessionManager.open(sm.getSessionFile()!);
    const stored = reopened
      .getEntries()
      .filter(isChangeEntry)
      .map((entry) => (entry as { data?: unknown }).data);
    expect(stored).toHaveLength(2);
    expect(stored.every(isSystemPromptChangeEntryData)).toBe(true);
    expect(stored[1]).toMatchObject({ initial: false, channel: "default" });

    forgetSystemPromptChangeBaseline(sessionId);
  });

  it("renders the new prompt and records a truthful diff block the first time an old session reloads", () => {
    const file = writeLegacySession();
    const rendered = migratedPrompt();
    const reopened = SessionManager.open(file);

    expect(persistedSystemPrompt(reopened)).toContain("OLD ADDENDUM");
    expect(persistedSystemPrompt(reopened)).toContain("Old read snippet");

    const entry = reloadDetection(reopened, rendered);

    expect(entry).not.toBeNull();
    expect(entry!.initial).toBe(false);
    expect(entry!.segments.map((segment) => `${segment.id}:${segment.status}`)).toEqual([
      "base:updated",
      "available-tools:updated",
      "guidelines:added",
      "pi-docs:added",
      "role:added",
      "sandbox:added",
      "cwd:updated",
      "append:removed",
    ]);

    reopened.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, entry);

    const migratedMessages = reopened.buildSessionProjection().messages;
    expect(getCurrentSystemPrompt(migratedMessages)).toContain("OLD ADDENDUM");
    const projected = projectSystemPromptMessages(migratedMessages, rendered.text);
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(getCurrentSystemPrompt(projected)).toBe(rendered.text);
    expect(getCurrentSystemPrompt(projected)).not.toContain("OLD ADDENDUM");
    expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["read"]);

    const reloadedAgain = SessionManager.open(file);
    forgetSystemPromptChangeBaseline(reopened.getSessionId());
    expect(reloadDetection(reloadedAgain, rendered)).toBeNull();
    expect(reloadedAgain.getEntries().filter(isChangeEntry)).toHaveLength(1);
  });

  it("keeps the historical block in place and replays it when the migrated session is compacted", () => {
    const sm = SessionManager.create(tempDir(), tempDir());
    const oldChange = buildSystemPromptChangeEntryData(
      "default",
      true,
      [{ id: "role", labelKey: "Role", mono: false, status: "added" }],
      "You are a helpful agent.",
    );
    sm.appendMessage({
      role: "system",
      content: "",
      modules: undefined,
      sections: { preamble: "OLD PREAMBLE", cwd: "<cwd>\n/old/place\n</cwd>" },
      timestamp: 100,
    } as never);
    const first = sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 200 } as never);
    sm.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, oldChange);
    sm.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "hello" }],
      api: "test-api",
      provider: "test-provider",
      model: "test-model",
      stopReason: "stop",
      timestamp: 300,
    } as never);
    sm.appendCompaction("summary", first, 10_000);
    const file = sm.getSessionFile()!;

    const reopened = SessionManager.open(file);
    const rendered = migratedPrompt();
    expect(persistedSystemPrompt(reopened)).toContain("OLD PREAMBLE");

    const context = buildSessionContext(reopened.getEntries() as never, reopened.getLeafId());
    expect(context.compactionPoints).toHaveLength(1);
    expect(context.systemPromptChanges).toHaveLength(1);
    const change = context.systemPromptChanges![0];
    expect(change.entryId).toBe(oldChange && reopened.getEntries().find(isChangeEntry)!.id);
    expect(change.data.initial).toBe(true);
    expect(change.beforeMessageEntryId).toBe(context.entryIds[context.entryIds.length - 1]);

    const projected = projectSystemPromptMessages(reopened.buildSessionProjection().messages, rendered.text);
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(getCurrentSystemPrompt(projected)).toBe(rendered.text);

    forgetSystemPromptChangeBaseline(sm.getSessionId());
    expect(reloadDetection(reopened, rendered)).toBeNull();
  });

  it("ignores change entries that are not valid when deciding the reload baseline", () => {
    const sm = SessionManager.create(tempDir(), tempDir());
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 200 } as never);
    sm.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, { version: 1, initial: "yes" });

    expect(activePathHasSystemPromptChangeEntry(sm)).toBe(false);

    const entries: SystemPromptChangeEntryData[] = [];
    const entry = detectSystemPromptChange({
      sessionId: randomUUID(),
      channel: "default",
      language: "en",
      finalSystemPrompt: "<tools>\n- read: Read\n</tools>",
      structured: [],
      hasExistingEntry: () => activePathHasSystemPromptChangeEntry(sm),
    });
    if (entry) entries.push(entry);
    forgetSystemPromptChangeBaseline(entry ? "" : "");

    expect(entries).toHaveLength(1);
    expect(entries[0].initial).toBe(true);
  });

  it("only counts change entries on the active leaf path when deciding the reload baseline", () => {
    const sm = SessionManager.create(tempDir(), tempDir());
    const user = sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1700000000000 });
    const oldChange = sm.appendCustomEntry(
      SYSTEM_PROMPT_CHANGE_ENTRY_TYPE,
      buildSystemPromptChangeEntryData(
        "default",
        true,
        [{ id: "role", labelKey: "Role", mono: false, status: "added" }],
        "You are a helpful agent.",
      ),
    );

    sm.branch(user);
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "branch message" }], timestamp: 1700000000001 });
    expect(activePathHasSystemPromptChangeEntry(sm)).toBe(false);

    const collect = (sessionId: string) => {
      const entries: SystemPromptChangeEntryData[] = [];
      const entry = detectSystemPromptChange({
        sessionId,
        channel: "default",
        language: "en",
        finalSystemPrompt: `<tools>\n- read: Read\n</tools>`,
        structured: [],
        hasExistingEntry: () => activePathHasSystemPromptChangeEntry(sm),
      });
      if (entry) entries.push(entry);
      forgetSystemPromptChangeBaseline(sessionId);
      return entries;
    };

    const onNewBranch = collect(randomUUID());
    expect(onNewBranch).toHaveLength(1);
    expect(onNewBranch[0].initial).toBe(true);

    sm.branch(oldChange);
    expect(activePathHasSystemPromptChangeEntry(sm)).toBe(true);
    expect(collect(randomUUID())).toEqual([]);
  });
});
