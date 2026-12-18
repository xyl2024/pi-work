import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";

import { runSystemPromptPipeline } from "@/lib/server/system-prompt/pipeline";
import { forgetSystemPromptChangeBaseline } from "@/lib/server/system-prompt/change-detection";
import { activePathHasSystemPromptChangeEntry } from "@/lib/server/sessions/reader";
import { PI_WORK_ROLE_PROMPT_BLOCK } from "@/lib/server/web-tool-guidance";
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
    const structured = [{ id: "role" as const, text: PI_WORK_ROLE_PROMPT_BLOCK }];

    const run = (systemPrompt: string) =>
      runSystemPromptPipeline({
        systemPrompt,
        channel: "default",
        prefix: null,
        override: null,
        stripDefaultSections: false,
        piDocsManaged: false,
        piDocsEnabled: () => true,
        language: "en",
        changeDetection: {
          sessionId,
          structuredSegments: structured,
          hasExistingEntry: () => sm.getEntries().some(isChangeEntry),
          appendEntry: (data) => {
            entries.push(data);
            sm.appendCustomEntry(SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, data);
          },
        },
      });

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
      runSystemPromptPipeline({
        systemPrompt: `<tools>\n- read: Read\n</tools>`,
        channel: "default",
        prefix: null,
        override: null,
        stripDefaultSections: false,
        piDocsManaged: false,
        piDocsEnabled: () => true,
        language: "en",
        changeDetection: {
          sessionId,
          structuredSegments: [],
          hasExistingEntry: () => activePathHasSystemPromptChangeEntry(sm),
          appendEntry: (data) => entries.push(data),
        },
      });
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
