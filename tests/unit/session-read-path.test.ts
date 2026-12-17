import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  listAllSessionsHeaderOnly,
  readSessionDetails,
  resolveParentSessionId,
  resolveSessionPath,
} from "@/lib/server/sessions/reader";
import { buildChatTimeline, buildTimelineDividers } from "@/lib/shared/chat-timeline";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");

const READER = "lib/server/sessions/reader.ts";
const PATHS = "lib/server/sessions/paths.ts";

function functionSource(file: string, marker: string): string {
  const source = read(file);
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`no ${marker} in ${file}`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end === -1 ? undefined : end);
}

const created: string[] = [];
const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
const savedDataDir = process.env.PI_WORK_DATA_DIR;

function sandbox(): { agentDir: string } {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-session-read-"));
  created.push(root);
  const agentDir = path.join(root, "agent");
  mkdirSync(agentDir, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_WORK_DATA_DIR = path.join(root, "data");
  return { agentDir };
}

function headerLine(id: string, extra: Record<string, unknown> = {}): string {
  return (
    JSON.stringify({
      type: "session",
      version: 3,
      id,
      timestamp: "2026-01-02T03:04:05.000Z",
      cwd: "/tmp/project",
      ...extra,
    }) + "\n"
  );
}

function writeSession(agentDir: string, fileName: string, header: string, ...lines: string[]): string {
  const dir = path.join(agentDir, "sessions", "--tmp-project--");
  mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  writeFileSync(filePath, [header, ...lines].join(""), "utf8");
  return filePath;
}

function clearCaches(): void {
  const g = globalThis as Record<string, unknown>;
  for (const key of Object.keys(g)) {
    if (key.startsWith("__piSession")) delete g[key];
  }
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  clearCaches();
});

describe("resolveParentSessionId", () => {
  it("maps the header's parentSession path to the parent's own id", () => {
    const { agentDir } = sandbox();
    const parentPath = writeSession(agentDir, "parent.jsonl", headerLine("parent-1"));
    writeSession(agentDir, "child.jsonl", headerLine("child-1", { parentSession: parentPath }));

    expect(resolveParentSessionId(parentPath)).toBe("parent-1");
  });

  it("answers undefined for no parent, a missing parent, and an unreadable one", () => {
    const { agentDir } = sandbox();
    const missing = path.join(agentDir, "sessions", "--tmp-project--", "gone.jsonl");
    const empty = writeSession(agentDir, "empty.jsonl", "");

    expect(resolveParentSessionId(undefined)).toBeUndefined();
    expect(resolveParentSessionId(missing)).toBeUndefined();
    expect(resolveParentSessionId(empty)).toBeUndefined();
  });
});

describe("resolveSessionPath", () => {
  it("resolves an id from the bounded header scan", async () => {
    const { agentDir } = sandbox();
    const filePath = writeSession(agentDir, "solo.jsonl", headerLine("solo-1"));
    clearCaches();

    await expect(resolveSessionPath("solo-1")).resolves.toBe(filePath);
  });

  it("returns null for an unknown id instead of guessing a path", async () => {
    const { agentDir } = sandbox();
    writeSession(agentDir, "solo.jsonl", headerLine("solo-1"));
    clearCaches();

    await expect(resolveSessionPath("nope")).resolves.toBeNull();
  });
});

describe("readSessionDetails: no global session scan", () => {
  it("resolves the parent id without listAllSessions", () => {
    const body = functionSource(READER, "export async function readSessionDetails");
    expect(body).not.toContain("listAllSessions(");
    expect(body).toContain("resolveParentSessionId(");
  });

  it("resolves paths through the session index instead of a full rescan", () => {
    const body = functionSource(PATHS, "export async function resolveSessionPath");
    expect(body).toContain("sessionPathFromIndex(");
    expect(read(READER)).not.toContain("SessionManager.listAll()");
  });
});

describe("firstMessage never carries pi's placeholder", () => {
  const imageOnlyMessage =
    JSON.stringify({
      type: "message",
      id: "m1",
      parentId: null,
      timestamp: "2026-01-02T03:04:06.000Z",
      message: {
        role: "user",
        timestamp: 1,
        content: [{ type: "image", data: "AAAA", mimeType: "image/png" }],
      },
    }) + "\n";

  it('header-only listing reports "" for an image-only first turn and for an empty file', async () => {
    const { agentDir } = sandbox();
    writeSession(agentDir, "image.jsonl", headerLine("image-1"), imageOnlyMessage);
    writeSession(agentDir, "header.jsonl", headerLine("header-1"));
    clearCaches();

    const rows = await listAllSessionsHeaderOnly();
    const byId = new Map(rows.map((r) => [r.id, r.firstMessage]));

    expect(byId.get("image-1")).toBe("");
    expect(byId.get("header-1")).toBe("");
  });

  it('readSessionDetails reports "" for an image-only first turn', async () => {
    const { agentDir } = sandbox();
    writeSession(agentDir, "image.jsonl", headerLine("image-2"), imageOnlyMessage);
    clearCaches();

    const details = await readSessionDetails("image-2");
    expect(details?.info?.firstMessage).toBe("");
  });
});

describe("the first user message is found past a huge system-prompt entry", () => {
  it("keeps scanning past an entry larger than one chunk", async () => {
    const { agentDir } = sandbox();
    const systemEntry =
      JSON.stringify({
        type: "message",
        id: "s1",
        parentId: null,
        timestamp: "2026-01-02T03:04:06.000Z",
        message: {
          role: "system",
          content: "",
          sections: [{ title: "identity", body: "y".repeat(40 * 1024) }],
          timestamp: 1,
        },
      }) + "\n";
    const userEntry =
      JSON.stringify({
        type: "message",
        id: "u1",
        parentId: "s1",
        timestamp: "2026-01-02T03:04:07.000Z",
        message: { role: "user", timestamp: 2, content: [{ type: "text", text: "move the language switch" }] },
      }) + "\n";
    writeSession(agentDir, "deep.jsonl", headerLine("deep-1"), systemEntry, userEntry);
    clearCaches();

    const rows = await listAllSessionsHeaderOnly();
    expect(rows.find((r) => r.id === "deep-1")?.firstMessage).toBe("move the language switch");
  });
});

describe("session change markers", () => {
  function messageLine(
    id: string,
    parentId: string | null,
    role: "user" | "assistant",
    text: string,
    timestamp: string,
  ): string {
    return (
      JSON.stringify({
        type: "message",
        id,
        parentId,
        timestamp,
        message: {
          role,
          ...(role === "assistant" ? { model: "test-model", provider: "test-provider" } : {}),
          timestamp: 1,
          content: [{ type: "text", text }],
        },
      }) + "\n"
    );
  }

  it("collects model and thinking-level changes in tree order, anchored to the next visible message", async () => {
    const { agentDir } = sandbox();
    const user1 = messageLine("u1", null, "user", "one", "2026-01-02T03:04:06.000Z");
    const model1 =
      JSON.stringify({
        type: "model_change",
        id: "mc1",
        parentId: "u1",
        timestamp: "2026-01-02T03:04:07.000Z",
        provider: "anthropic",
        modelId: "claude-x",
      }) + "\n";
    const user2 = messageLine("u2", "mc1", "user", "two", "2026-01-02T03:04:08.000Z");
    const thinking1 =
      JSON.stringify({
        type: "thinking_level_change",
        id: "tl1",
        parentId: "u2",
        timestamp: "2026-01-02T03:04:09.000Z",
        thinkingLevel: "high",
      }) + "\n";
    const assistant1 = messageLine("a1", "tl1", "assistant", "three", "2026-01-02T03:04:10.000Z");
    const model2 =
      JSON.stringify({
        type: "model_change",
        id: "mc2",
        parentId: "a1",
        timestamp: "2026-01-02T03:04:11.000Z",
        provider: "openai",
        modelId: "gpt-x",
      }) + "\n";
    writeSession(
      agentDir,
      "changes.jsonl",
      headerLine("changes-1"),
      user1,
      model1,
      user2,
      thinking1,
      assistant1,
      model2,
    );
    clearCaches();

    const details = await readSessionDetails("changes-1");
    expect(details?.context.changeMarkers).toEqual([
      {
        entryId: "mc1",
        kind: "model",
        provider: "anthropic",
        modelId: "claude-x",
        beforeMessageEntryId: "u2",
        timestamp: "2026-01-02T03:04:07.000Z",
      },
      {
        entryId: "tl1",
        kind: "thinking_level",
        thinkingLevel: "high",
        beforeMessageEntryId: "a1",
        timestamp: "2026-01-02T03:04:09.000Z",
      },
      { entryId: "mc2", kind: "model", provider: "openai", modelId: "gpt-x", timestamp: "2026-01-02T03:04:11.000Z" },
    ]);
  });

  it("collects a thinking-level change anchored to the next visible message", async () => {
    const { agentDir } = sandbox();
    const user1 = messageLine("u1", null, "user", "one", "2026-01-02T03:04:06.000Z");
    const thinking1 =
      JSON.stringify({
        type: "thinking_level_change",
        id: "tl1",
        parentId: "u1",
        timestamp: "2026-01-02T03:04:07.000Z",
        thinkingLevel: "medium",
      }) + "\n";
    const assistant1 = messageLine("a1", "tl1", "assistant", "two", "2026-01-02T03:04:08.000Z");
    writeSession(agentDir, "thinking.jsonl", headerLine("thinking-1"), user1, thinking1, assistant1);
    clearCaches();

    const details = await readSessionDetails("thinking-1");
    expect(details?.context.changeMarkers).toEqual([
      {
        entryId: "tl1",
        kind: "thinking_level",
        thinkingLevel: "medium",
        beforeMessageEntryId: "a1",
        timestamp: "2026-01-02T03:04:07.000Z",
      },
    ]);
  });

  it("returns an empty list for sessions written before change tracking", async () => {
    const { agentDir } = sandbox();
    writeSession(
      agentDir,
      "legacy.jsonl",
      headerLine("legacy-1"),
      messageLine("u1", null, "user", "hello", "2026-01-02T03:04:06.000Z"),
    );
    clearCaches();

    const details = await readSessionDetails("legacy-1");
    expect(details?.context.changeMarkers).toEqual([]);
  });
});

describe("session system prompt changes", () => {
  function messageLine(
    id: string,
    parentId: string | null,
    role: "user" | "assistant",
    text: string,
    timestamp: string,
  ): string {
    return (
      JSON.stringify({
        type: "message",
        id,
        parentId,
        timestamp,
        message: {
          role,
          ...(role === "assistant" ? { model: "test-model", provider: "test-provider" } : {}),
          timestamp: 1,
          content: [{ type: "text", text }],
        },
      }) + "\n"
    );
  }

  function changeLine(id: string, parentId: string | null, timestamp: string, data: unknown): string {
    return (
      JSON.stringify({
        type: "custom",
        id,
        parentId,
        timestamp,
        customType: "system_prompt_change",
        data,
      }) + "\n"
    );
  }

  const initialData = {
    version: 1,
    initial: true,
    channel: "default",
    segments: [
      { id: "role", labelKey: "Role", mono: false, status: "added" },
      { id: "sandbox", labelKey: "Sandbox", mono: false, status: "added" },
    ],
  };

  const diffData = {
    version: 1,
    initial: false,
    channel: "override",
    segments: [{ id: "override", labelKey: "Override content", mono: false, status: "updated" }],
  };

  it("reads valid entries in tree order anchored to the next visible message without touching messages", async () => {
    const { agentDir } = sandbox();
    const user1 = messageLine("u1", null, "user", "one", "2026-01-02T03:04:06.000Z");
    const change1 = changeLine("spc1", "u1", "2026-01-02T03:04:07.000Z", initialData);
    const assistant1 = messageLine("a1", "spc1", "assistant", "two", "2026-01-02T03:04:08.000Z");
    const change2 = changeLine("spc2", "a1", "2026-01-02T03:04:09.000Z", diffData);
    const assistant2 = messageLine("a2", "spc2", "assistant", "three", "2026-01-02T03:04:10.000Z");
    writeSession(agentDir, "prompt.jsonl", headerLine("prompt-1"), user1, change1, assistant1, change2, assistant2);
    clearCaches();

    const details = await readSessionDetails("prompt-1");
    expect(details?.context.messages.map((message) => message.role)).toEqual(["user", "assistant", "assistant"]);
    expect(details?.context.systemPromptChanges).toEqual([
      {
        entryId: "spc1",
        data: initialData,
        beforeMessageEntryId: "a1",
        timestamp: "2026-01-02T03:04:07.000Z",
      },
      {
        entryId: "spc2",
        data: diffData,
        beforeMessageEntryId: "a2",
        timestamp: "2026-01-02T03:04:09.000Z",
      },
    ]);
  });

  it("skips malformed change entries and keeps the valid ones", async () => {
    const { agentDir } = sandbox();
    const user1 = messageLine("u1", null, "user", "one", "2026-01-02T03:04:06.000Z");
    const bad = changeLine("bad", "u1", "2026-01-02T03:04:07.000Z", { version: 2, segments: [] });
    const good = changeLine("spc1", "bad", "2026-01-02T03:04:08.000Z", initialData);
    const assistant1 = messageLine("a1", "spc1", "assistant", "two", "2026-01-02T03:04:09.000Z");
    writeSession(agentDir, "bad.jsonl", headerLine("bad-1"), user1, bad, good, assistant1);
    clearCaches();

    const details = await readSessionDetails("bad-1");
    expect(details?.context.systemPromptChanges?.map((change) => change.entryId)).toEqual(["spc1"]);
    expect(details?.context.systemPromptChanges?.[0].beforeMessageEntryId).toBe("a1");
  });

  it("replays the same divider anchors on reload as the live projection", async () => {
    const { agentDir } = sandbox();
    const user1 = messageLine("u1", null, "user", "one", "2026-01-02T03:04:06.000Z");
    const change1 = changeLine("spc1", "u1", "2026-01-02T03:04:07.000Z", initialData);
    const assistant1 = messageLine("a1", "spc1", "assistant", "two", "2026-01-02T03:04:08.000Z");
    writeSession(agentDir, "replay.jsonl", headerLine("replay-1"), user1, change1, assistant1);
    clearCaches();

    const details = await readSessionDetails("replay-1");
    const context = details!.context;
    const timeline = buildChatTimeline({
      messages: context.messages,
      entryIds: context.entryIds,
      entryTimestamps: context.entryTimestamps ?? [],
    });
    const dividers = buildTimelineDividers({
      timeline,
      entryIds: context.entryIds,
      systemPromptChanges: context.systemPromptChanges,
    });
    expect(dividers.beforeVisible.get(1)).toEqual([
      { kind: "system_prompt", change: context.systemPromptChanges?.[0] },
    ]);
  });
});
