import { getCurrentSystemPrompt, getCurrentTools, type Tool } from "@earendil-works/pi-ai";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { projectSystemPromptMessages, SystemPromptRequestProjection } from "@/lib/server/system-prompt/projection";

const readTool: Tool = {
  name: "read",
  description: "Read a file",
  parameters: { type: "object", properties: {}, required: [] },
};
const bashTool: Tool = {
  name: "bash",
  description: "Run a command",
  parameters: { type: "object", properties: {}, required: [] },
};

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-work-projection-"));
  created.push(dir);
  return dir;
}

function systemMessage(content: string, extra: Record<string, unknown> = {}) {
  return { role: "system", content, timestamp: 100, ...extra };
}

function userMessage(text: string) {
  return { role: "user", content: [{ type: "text", text }], timestamp: 200 };
}

function assistantMessage(text: string) {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    stopReason: "stop",
    timestamp: 300,
  };
}

describe("request-time system prompt projection", () => {
  it("replaces the leading system message content and keeps tool declarations", () => {
    const messages = [
      systemMessage("old prompt", { toolsAdded: [readTool], toolsRemoved: [{ name: "write" }] }),
      userMessage("hello"),
    ];

    const projected = projectSystemPromptMessages(messages, "new prompt");

    expect(projected[0]).toMatchObject({
      role: "system",
      content: "new prompt",
      toolsAdded: [readTool],
      toolsRemoved: [{ name: "write" }],
      timestamp: 100,
    });
    expect(getCurrentSystemPrompt(projected)).toBe("new prompt");
    expect(projected.slice(1)).toEqual([userMessage("hello")]);
  });

  it("keeps a tool loadout expressed across later system patches", () => {
    const messages = [
      systemMessage("old prompt", { toolsAdded: [readTool] }),
      userMessage("hello"),
      { role: "system", content: "", toolsRemoved: [{ name: "read" }], toolsAdded: [bashTool], timestamp: 150 },
      assistantMessage("done"),
    ];

    const projected = projectSystemPromptMessages(messages, "new prompt");

    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(projected[0]).toMatchObject({ role: "system", content: "new prompt" });
    expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["bash"]);
    expect(projected.filter((message) => message.role !== "system").map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
  });

  it("replaces legacy section patches instead of appending to the new prompt", () => {
    const messages = [
      systemMessage("", { sections: { preamble: "old preamble", tools: "old tools" } }),
      userMessage("hello"),
      { role: "system", content: "", sections: { cwd: "/old" }, timestamp: 150 },
    ];

    const projected = projectSystemPromptMessages(messages, "full prompt");

    expect(projected[0]).not.toHaveProperty("sections");
    expect(getCurrentSystemPrompt(projected)).toBe("full prompt");
  });

  it("is deterministic and idempotent", () => {
    const messages = [
      systemMessage("old prompt", { toolsAdded: [readTool, bashTool] }),
      userMessage("hello"),
      { role: "system", content: "patch", sections: { skills: "old skills" }, timestamp: 150 },
    ];
    const snapshot = structuredClone(messages);

    const first = projectSystemPromptMessages(messages, "rendered prompt");
    const repeated = projectSystemPromptMessages(messages, "rendered prompt");
    const reprojected = projectSystemPromptMessages(first, "rendered prompt");

    expect(first).toEqual(repeated);
    expect(reprojected).toEqual(first);
    expect(messages).toEqual(snapshot);
  });

  it("prepends a single system message at index 0 when the transcript has no leading system message", () => {
    const messages = [userMessage("hello"), { role: "system", content: "", toolsAdded: [bashTool], timestamp: 20 }];

    const projected = projectSystemPromptMessages(messages, "prompt");

    expect(projected[0]).toMatchObject({ role: "system", content: "prompt", toolsAdded: [bashTool] });
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(projected.slice(1)).toEqual([userMessage("hello")]);
  });

  it("leaves an empty transcript empty when there is nothing to project", () => {
    expect(projectSystemPromptMessages([], "")).toEqual([]);
  });
});

describe("per-request prompt projection lifecycle", () => {
  it("reuses the projection and render result for a retried request with the same transcript", () => {
    const projection = new SystemPromptRequestProjection<{ role: string }, { text: string }>();
    const messages = [systemMessage("old prompt", { toolsAdded: [readTool] }), userMessage("hello")];
    let renders = 0;
    const render = () => ({ text: `prompt-${++renders}` });

    const first = projection.project(messages, render);
    const retry = projection.project(structuredClone(messages), render);

    expect(first.fresh).toBe(true);
    expect(retry.fresh).toBe(false);
    expect(retry.messages).toEqual(first.messages);
    expect(retry.rendered).toBe(first.rendered);
    expect(renders).toBe(1);
    expect(projection.lastProjectedPrompt()).toBe("prompt-1");
  });

  it("re-renders when the transcript changes and on a fresh session re-entry", () => {
    const messages = [systemMessage("old prompt", { toolsAdded: [readTool] }), userMessage("hello")];
    const firstSession = new SystemPromptRequestProjection<{ role: string }, { text: string }>();
    let renders = 0;
    const render = () => ({ text: `prompt-${++renders}` });

    expect(firstSession.project(messages, render).fresh).toBe(true);
    const extended = [...messages, assistantMessage("done")];
    expect(firstSession.project(extended, render).fresh).toBe(true);
    expect(renders).toBe(2);

    const reenteredSession = new SystemPromptRequestProjection<{ role: string }, { text: string }>();
    expect(reenteredSession.project(messages, render).fresh).toBe(true);
    expect(renders).toBe(3);
  });

  it("keeps an on-demand tool load in the projected transcript while the prompt stays the rendered one", () => {
    const messages = [
      systemMessage("", { toolsAdded: [readTool] }),
      userMessage("hello"),
      { role: "system", content: "", toolsAdded: [bashTool], timestamp: 150 },
    ];

    const projected = projectSystemPromptMessages(messages, "prompt");

    expect(projected[0]).toMatchObject({ role: "system", content: "prompt" });
    expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["read", "bash"]);
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
  });
});

describe("request projection through session compaction and reload", () => {
  it("keeps one leading system message with the current prompt and tools after compaction and reopening", () => {
    const dir = tempDir();
    const manager = SessionManager.create(dir, dir);
    const systemEntry = manager.appendMessage(
      systemMessage("", {
        sections: { preamble: "old preamble", tools: "old tools" },
        toolsAdded: [readTool],
      }) as never,
    );
    manager.appendMessage(userMessage("first") as never);
    manager.appendMessage(assistantMessage("answer") as never);
    manager.appendMessage(userMessage("second") as never);
    manager.appendMessage(assistantMessage("answer two") as never);
    manager.appendCompaction("summary", systemEntry, 10_000);

    const compacted = manager.buildSessionProjection().messages;
    expect(compacted[0]?.role).toBe("system");

    const projected = projectSystemPromptMessages(compacted, "compacted prompt");
    expect(projected[0]).toMatchObject({ role: "system", content: "compacted prompt" });
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(getCurrentSystemPrompt(projected)).toBe("compacted prompt");
    expect(getCurrentTools(projected).map((tool) => tool.name)).toEqual(["read"]);

    const reopened = SessionManager.open(manager.getSessionFile()!);
    const reloaded = projectSystemPromptMessages(reopened.buildSessionProjection().messages, "compacted prompt");
    expect(reloaded).toEqual(projected);
  });

  it("projects a reloaded session with only message history unchanged at index 0", () => {
    const dir = tempDir();
    const manager = SessionManager.create(dir, dir);
    manager.appendMessage(userMessage("before reload") as never);
    manager.appendMessage(assistantMessage("saved") as never);

    const reopened = SessionManager.open(manager.getSessionFile()!);
    const projected = projectSystemPromptMessages(reopened.buildSessionProjection().messages, "reloaded prompt");

    expect(projected[0]).toMatchObject({ role: "system", content: "reloaded prompt" });
    expect(projected.filter((message) => message.role === "system")).toHaveLength(1);
    expect(projected.slice(1).map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(getCurrentSystemPrompt(projected)).toBe("reloaded prompt");
  });
});
