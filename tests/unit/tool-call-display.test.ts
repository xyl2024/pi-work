import { describe, expect, it } from "vitest";
import {
  buildDiffLines,
  classifyToolCall,
  describeToolCall,
  getToolPreview,
  getToolTitle,
  isToolResultEmpty,
  summarizeTurn,
  toolCallDiffStats,
  type ToolCallKind,
  type ToolPathResolver,
} from "@/lib/shared/tool-call-display";
import type {
  AgentMessage,
  AssistantMessage,
  ToolResultMessage,
} from "@/lib/shared/types";

function assistantWithCalls(
  calls: Array<{ id: string; toolName: string; input: Record<string, unknown> }>,
): AssistantMessage {
  return {
    role: "assistant",
    model: "test-model",
    provider: "test-provider",
    content: calls.map((c) => ({
      type: "toolCall" as const,
      toolCallId: c.id,
      toolName: c.toolName,
      input: c.input,
    })),
  };
}

function imageBlock(data: string) {
  return {
    type: "image" as const,
    source: { type: "base64" as const, media_type: "image/png", data },
  };
}

function textResult(
  toolCallId: string,
  text: string,
  extra?: Partial<ToolResultMessage>,
): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId,
    content: [{ type: "text", text }],
    ...extra,
  };
}

const resolvePath: ToolPathResolver = (raw, cwd) =>
  raw.startsWith("/") ? raw : cwd ? `${cwd}/${raw}` : null;

const PATCH_ONE_ONE = ["@@ -1,2 +1,2 @@", "-old", "+new", " context"].join("\n");

describe("classifyToolCall", () => {
  it("maps the tool names the chat UI switches on today", () => {
    const cases: Record<string, ToolCallKind> = {
      read: "read",
      edit: "file-mutation",
      write: "file-mutation",
      bash: "shell",
      powershell: "shell",
      subagent: "other",
      grep: "other",
      find: "other",
      ls: "other",
      "": "other",
    };
    for (const [toolName, kind] of Object.entries(cases)) {
      expect(classifyToolCall(toolName), toolName).toBe(kind);
    }
  });
});

describe("toolCallDiffStats", () => {
  it("takes edit counts from the result details' unified patch", () => {
    const stats = toolCallDiffStats(
      { toolName: "edit", input: { path: "/repo/a.ts" } },
      textResult("e1", "ok", { details: { patch: PATCH_ONE_ONE } }),
    );
    expect(stats).toEqual({ additions: 1, deletions: 1 });
  });

  it("falls back to edit's display diff", () => {
    const stats = toolCallDiffStats(
      { toolName: "edit", input: { path: "/repo/a.ts" } },
      textResult("e1", "ok", { details: { diff: "+1 new\n-2 old" } }),
    );
    expect(stats).toEqual({ additions: 1, deletions: 1 });
  });

  it("takes write counts from the tool input content (no result needed)", () => {
    const stats = toolCallDiffStats({
      toolName: "write",
      input: { path: "/repo/a.ts", content: "line1\nline2\n" },
    });
    expect(stats).toEqual({ additions: 2, deletions: 0 });
  });

  it("returns null for an errored edit / write", () => {
    expect(
      toolCallDiffStats(
        { toolName: "edit", input: { path: "/repo/a.ts" } },
        textResult("e1", "boom", { isError: true, details: { patch: PATCH_ONE_ONE } }),
      ),
    ).toBeNull();
    expect(
      toolCallDiffStats(
        { toolName: "write", input: { path: "/repo/a.ts", content: "line\n" } },
        textResult("w1", "boom", { isError: true }),
      ),
    ).toBeNull();
  });

  it("returns null when the tool is not a file mutation or the data is missing", () => {
    expect(
      toolCallDiffStats({ toolName: "read", input: { path: "/repo/a.ts" } }, textResult("r1", "ok")),
    ).toBeNull();
    expect(
      toolCallDiffStats({ toolName: "edit", input: { path: "/repo/a.ts" } }, textResult("e1", "ok")),
    ).toBeNull();
    expect(toolCallDiffStats({ toolName: "write", input: { path: "/repo/a.ts" } })).toBeNull();
  });
});

describe("isToolResultEmpty", () => {
  it("treats a missing result as not empty (nothing to judge yet)", () => {
    expect(isToolResultEmpty(undefined)).toBe(false);
  });

  it("normalizes the empty string and pi's '(no output)' marker", () => {
    expect(isToolResultEmpty(textResult("t1", ""))).toBe(true);
    expect(isToolResultEmpty(textResult("t1", "   \n  "))).toBe(true);
    expect(isToolResultEmpty(textResult("t1", "(no output)"))).toBe(true);
    expect(isToolResultEmpty(textResult("t1", "  (no output) \n"))).toBe(true);
  });

  it("is false when the result carries images but no text", () => {
    expect(
      isToolResultEmpty({ role: "toolResult", toolCallId: "t1", content: [imageBlock("AAAA")] }),
    ).toBe(false);
    expect(
      isToolResultEmpty({
        role: "toolResult",
        toolCallId: "t1",
        content: [imageBlock("AAAA"), imageBlock("BBBB")],
      }),
    ).toBe(false);
  });

  it("is false when the result carries text and true with no text blocks", () => {
    expect(isToolResultEmpty(textResult("t1", "actual output"))).toBe(false);
    expect(
      isToolResultEmpty({ role: "toolResult", toolCallId: "t1", content: [] }),
    ).toBe(true);
  });
});

describe("summarizeTurn", () => {
  it("merges a file that was read then edited into a single read-first chip", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "r1", toolName: "read", input: { path: "src/a.ts" } },
        { id: "e1", toolName: "edit", input: { path: "src/a.ts" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([
      ["r1", textResult("r1", "file body")],
      ["e1", textResult("e1", "edited", { details: { patch: PATCH_ONE_ONE } })],
    ]);

    const summary = summarizeTurn(messages, resultsById, "/repo", resolvePath);

    expect(summary.readFiles).toHaveLength(1);
    expect(summary.readFiles[0]).toEqual({
      path: "/repo/src/a.ts",
      name: "a.ts",
      diffStats: { additions: 1, deletions: 1 },
    });
    expect(summary.diffStats).toEqual({ additions: 1, deletions: 1 });
  });

  it("keeps the mutation's stats when the file is edited before it is read", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "e1", toolName: "edit", input: { path: "src/a.ts" } },
        { id: "r1", toolName: "read", input: { path: "src/a.ts" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([
      ["e1", textResult("e1", "edited", { details: { patch: PATCH_ONE_ONE } })],
      ["r1", textResult("r1", "file body")],
    ]);

    const summary = summarizeTurn(messages, resultsById, "/repo", resolvePath);

    expect(summary.readFiles).toHaveLength(1);
    expect(summary.readFiles[0].diffStats).toEqual({ additions: 1, deletions: 1 });
    expect(summary.diffStats).toEqual({ additions: 1, deletions: 1 });
  });

  it("keeps a read-only file's chip free of stats and dedupes repeat reads", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "r1", toolName: "read", input: { path: "src/a.ts" } },
        { id: "r2", toolName: "read", input: { path: "src/a.ts" } },
        { id: "r3", toolName: "read", input: { path: "src/b.ts" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([
      ["r1", textResult("r1", "a")],
      ["r2", textResult("r2", "a")],
      ["r3", textResult("r3", "b")],
    ]);

    const summary = summarizeTurn(messages, resultsById, "/repo", resolvePath);

    expect(summary.readFiles.map((f) => f.path)).toEqual(["/repo/src/a.ts", "/repo/src/b.ts"]);
    expect(summary.readFiles[0].diffStats).toBeNull();
    expect(summary.diffStats).toBeNull();
  });

  it("skips errored read / edit / write calls from both chips and totals", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "r1", toolName: "read", input: { path: "src/missing.ts" } },
        { id: "e1", toolName: "edit", input: { path: "src/a.ts" } },
        { id: "w1", toolName: "write", input: { path: "src/b.ts", content: "x\ny\n" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([
      ["r1", textResult("r1", "ENOENT", { isError: true })],
      ["e1", textResult("e1", "boom", { isError: true, details: { patch: PATCH_ONE_ONE } })],
      ["w1", textResult("w1", "boom", { isError: true })],
    ]);

    const summary = summarizeTurn(messages, resultsById, "/repo", resolvePath);

    expect(summary.readFiles).toEqual([]);
    expect(summary.diffStats).toBeNull();
  });

  it("sums write counts from input and edit counts from details across the turn", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "w1", toolName: "write", input: { path: "src/b.ts", content: "one\ntwo\nthree\n" } },
      ]),
      assistantWithCalls([
        { id: "e1", toolName: "edit", input: { path: "src/a.ts" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([
      ["w1", textResult("w1", "written")],
      ["e1", textResult("e1", "edited", { details: { patch: PATCH_ONE_ONE } })],
    ]);

    const summary = summarizeTurn(messages, resultsById, "/repo", resolvePath);

    expect(summary.readFiles.map((f) => f.path)).toEqual(["/repo/src/b.ts", "/repo/src/a.ts"]);
    expect(summary.readFiles[0].diffStats).toEqual({ additions: 3, deletions: 0 });
    expect(summary.readFiles[1].diffStats).toEqual({ additions: 1, deletions: 1 });
    expect(summary.diffStats).toEqual({ additions: 4, deletions: 1 });
  });

  it("counts a mutation without a resolvable path in the total but not as a chip", () => {
    const messages: AgentMessage[] = [
      assistantWithCalls([
        { id: "w1", toolName: "write", input: { content: "solo\n" } },
        { id: "r1", toolName: "read", input: { path: "src/relative.ts" } },
      ]),
    ];
    const resultsById = new Map<string, ToolResultMessage>([["w1", textResult("w1", "written")]]);

    const summary = summarizeTurn(messages, resultsById, null, resolvePath);

    expect(summary.readFiles).toEqual([]);
    expect(summary.diffStats).toEqual({ additions: 1, deletions: 0 });
  });
});


describe("getToolTitle", () => {
  it("appends the action to the subagent tool name", () => {
    expect(getToolTitle({ toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } }))
      .toEqual({ name: "subagent spawn", preview: "explorer · Explore" });
    expect(getToolTitle({ toolName: "subagent", input: { action: "wait", task_id: "t1" } }))
      .toEqual({ name: "subagent wait", preview: "t1" });
  });

  it("falls back to the bare tool name when the action is missing or unknown", () => {
    expect(getToolTitle({ toolName: "subagent", input: { description: "Explore" } }))
      .toEqual({ name: "subagent", preview: "Explore" });
    expect(getToolTitle({ toolName: "subagent", input: { action: "bogus", description: "Explore" } }))
      .toEqual({ name: "subagent", preview: "Explore" });
  });

  it("leaves other tools untouched", () => {
    expect(getToolTitle({ toolName: "bash", input: { command: "ls" } }))
      .toEqual({ name: "bash", preview: "ls" });
  });
});

describe("getToolPreview for subagent actions", () => {
  it("previews each action from the input it actually reads", () => {
    expect(getToolPreview({ toolName: "subagent", input: { action: "continue", description: "Next turn" } })).toBe("Next turn");
    expect(getToolPreview({ toolName: "subagent", input: { action: "cancel", task_id: "t2" } })).toBe("t2");
    expect(getToolPreview({ toolName: "subagent", input: { action: "list", status: "running" } })).toBe("running");
    expect(getToolPreview({ toolName: "subagent", input: { action: "get", session_id: "s1" } })).toBe("s1");
  });

  it("previews shell calls from the description and falls back to the command's first line", () => {
    expect(getToolPreview({ toolName: "bash", input: { command: "pnpm test", description: "Run the test suite" } }))
      .toBe("Run the test suite");
    expect(getToolPreview({ toolName: "powershell", input: { command: "Get-ChildItem", description: "List files" } }))
      .toBe("List files");
    expect(getToolPreview({ toolName: "bash", input: { command: "git status\n  --short" } }))
      .toBe("git status");
  });
});

const translate = (key: string) => key;

describe("describeToolCall", () => {
  it("describes a read as a file row with a text panel", () => {
    const view = describeToolCall(
      { toolName: "read", input: { path: "src/a.ts" } },
      textResult("r1", "file body", { durationMs: 320 }),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "file-text",
      label: "Read file",
      summary: "a.ts",
      summaryTitle: "/repo/src/a.ts",
      status: "success",
      diffStats: null,
      duration: "320ms",
      copyText: "file body",
    });
    expect(view.panel).toEqual({
      kind: "text",
      headerLabel: "a.ts",
      headerTitle: "/repo/src/a.ts",
      headerSub: null,
      body: "file body",
      bodyEmpty: false,
    });
  });

  it("keeps an absolute path untouched and leaves the summary empty without one", () => {
    const absolute = describeToolCall(
      { toolName: "read", input: { path: "/home/me/a.ts" } },
      textResult("r1", "body"),
      { cwd: "/repo", t: translate },
    );
    expect(absolute.summaryTitle).toBe("/home/me/a.ts");

    const bare = describeToolCall({ toolName: "read", input: {} }, undefined, { t: translate });
    expect(bare.summary).toBe("");
    expect(bare.summaryTitle).toBeNull();
    expect(bare.label).toBe("Read file");
    expect(bare.status).toBe("running");
    expect(bare.duration).toBeNull();
    expect(bare.copyText).toBe("");
    expect(bare.panel).toEqual({
      kind: "text",
      headerLabel: "",
      headerTitle: null,
      headerSub: null,
      body: null,
      bodyEmpty: false,
    });
  });
});

describe("describeToolCall diff panels", () => {
  it("describes a write as added lines with counts from its input", () => {
    const view = describeToolCall(
      { toolName: "write", input: { path: "src/b.ts", content: "one\ntwo" } },
      textResult("w1", "written", { durationMs: 1000 }),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "file-plus",
      label: "Write file",
      summary: "b.ts",
      summaryTitle: "/repo/src/b.ts",
      status: "success",
      diffStats: { additions: 2, deletions: 0 },
      duration: "1.0s",
      copyText: "+one\n+two",
    });
    expect(view.panel).toEqual({
      kind: "diff",
      path: "/repo/src/b.ts",
      lines: [
        { kind: "added", text: "one" },
        { kind: "added", text: "two" },
      ],
    });
  });

  it("describes an edit as removed then added lines with counts from the result", () => {
    const view = describeToolCall(
      { toolName: "edit", input: { path: "/repo/a.ts", oldText: "old", newText: "new" } },
      textResult("e1", "edited", { durationMs: 1200, details: { patch: PATCH_ONE_ONE } }),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "file-pen",
      label: "Edit file",
      summary: "a.ts",
      summaryTitle: "/repo/a.ts",
      status: "success",
      diffStats: { additions: 1, deletions: 1 },
      duration: "1.2s",
      copyText: "-old\n+new",
    });
    expect(view.panel).toEqual({
      kind: "diff",
      path: "/repo/a.ts",
      lines: [
        { kind: "removed", text: "old" },
        { kind: "added", text: "new" },
      ],
    });
  });

  it("walks every edit of an edits array in order", () => {
    expect(
      buildDiffLines("edit", {
        edits: [
          { oldText: "a1", newText: "b1" },
          { oldText: "a2", newText: "b2" },
        ],
      }),
    ).toEqual([
      { kind: "removed", text: "a1" },
      { kind: "added", text: "b1" },
      { kind: "removed", text: "a2" },
      { kind: "added", text: "b2" },
    ]);
  });

  it("normalizes CRLF endings and keeps blank lines as a single empty line", () => {
    expect(buildDiffLines("write", { content: "a\r\nb\r\n" })).toEqual([
      { kind: "added", text: "a" },
      { kind: "added", text: "b" },
      { kind: "added", text: "" },
    ]);
    expect(buildDiffLines("edit", { oldText: "a\r\nb", newText: "c\r\nd" })).toEqual([
      { kind: "removed", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "c" },
      { kind: "added", text: "d" },
    ]);
  });

  it("yields no lines for empty write content", () => {
    expect(buildDiffLines("write", { content: "" })).toEqual([]);
    expect(buildDiffLines("write", {})).toEqual([]);
  });

  it("yields no lines when an edit carries no text at all", () => {
    expect(buildDiffLines("edit", {})).toEqual([]);
    expect(buildDiffLines("edit", { edits: [] })).toEqual([]);
    expect(buildDiffLines("edit", { edits: [null, 3, { oldText: "x" }] })).toEqual([
      { kind: "removed", text: "x" },
    ]);
  });
});

describe("describeToolCall shell panels", () => {
  it("describes bash from its command summary and copies the command", () => {
    const view = describeToolCall(
      { toolName: "bash", input: { command: "pnpm test\n  --watch", description: "Run tests" } },
      textResult("b1", "ok\n", { durationMs: 7340 }),
      { cwd: "/work/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "terminal",
      label: "Run command",
      summary: "Run tests",
      summaryTitle: null,
      status: "success",
      diffStats: null,
      duration: "7.3s",
      copyText: "pnpm test\n  --watch",
    });
    expect(view.panel).toEqual({
      kind: "shell",
      cwdName: "repo",
      command: "pnpm test\n  --watch",
      language: "bash",
      output: "ok\n",
      outputEmpty: false,
    });
  });

  it("falls back to the command's first line and marks powershell language", () => {
    const view = describeToolCall(
      { toolName: "powershell", input: { command: "Get-ChildItem\n  -Recurse" } },
      undefined,
      { t: translate },
    );

    expect(view).toMatchObject({
      icon: "terminal",
      label: "Run command",
      summary: "Get-ChildItem",
      status: "running",
      duration: null,
    });
    expect(view.panel).toEqual({
      kind: "shell",
      cwdName: "",
      command: "Get-ChildItem\n  -Recurse",
      language: "powershell",
      output: null,
      outputEmpty: false,
    });
  });

  it("normalizes empty and '(no output)' results", () => {
    const shell = describeToolCall(
      { toolName: "bash", input: { command: "true" } },
      textResult("b1", "(no output)"),
      { t: translate },
    );
    expect(shell.panel).toMatchObject({ kind: "shell", outputEmpty: true, output: "(no output)" });

    const read = describeToolCall(
      { toolName: "read", input: { path: "/repo/a.ts" } },
      textResult("r1", "   \n"),
      { t: translate },
    );
    expect(read.panel).toMatchObject({ kind: "text", bodyEmpty: true });
    expect(read.copyText).toBe("   \n");
  });
});

describe("describeToolCall subagent and unknown tools", () => {
  it("labels a subagent call and shows its task in a text panel", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } },
      textResult("s1", "report"),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "bot",
      label: "Subagent",
      summary: "explorer · Explore",
      summaryTitle: null,
      status: "success",
      copyText: "report",
    });
    expect(view.panel).toEqual({
      kind: "text",
      headerLabel: "explorer",
      headerTitle: null,
      headerSub: "Explore",
      body: "report",
      bodyEmpty: false,
    });
  });

  it("labels the legacy spawn tool like the subagent tool", () => {
    const view = describeToolCall(
      { toolName: "spawn_subagent", input: { subagent_type: "explorer", description: "Explore" } },
      textResult("s1", "report"),
      { t: translate },
    );

    expect(view).toMatchObject({ icon: "bot", label: "Subagent", summary: "explorer · Explore" });
    expect(view.panel).toMatchObject({ kind: "text", headerLabel: "explorer" });
  });

  it("falls back to the raw tool name, no icon and a json panel for unknown tools", () => {
    const view = describeToolCall(
      { toolName: "web_search", input: { query: "pi work" } },
      textResult("u1", "results"),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: null,
      label: "web_search",
      summary: "pi work",
      summaryTitle: null,
      status: "success",
      diffStats: null,
      duration: null,
    });
    expect(view.panel).toEqual({
      kind: "json",
      body: JSON.stringify({ query: "pi work" }, null, 2),
      result: "results",
      resultEmpty: false,
    });
    expect(view.copyText).toBe(JSON.stringify({ query: "pi work" }, null, 2));
  });

  it("leaves the summary empty for an unknown tool without input", () => {
    const view = describeToolCall({ toolName: "mystery", input: {} }, undefined, { t: translate });

    expect(view.summary).toBe("");
    expect(view.label).toBe("mystery");
    expect(view.status).toBe("running");
    expect(view.panel).toEqual({ kind: "json", body: "{}", result: null, resultEmpty: false });
  });
});

describe("describeToolCall status", () => {
  it("is running when no result arrived yet", () => {
    const view = describeToolCall(
      { toolName: "bash", input: { command: "ls" } },
      undefined,
      { t: translate },
    );

    expect(view.status).toBe("running");
    expect(view.panel).toMatchObject({ kind: "shell", output: null, outputEmpty: false });
  });

  it("drops the diff stats of a failed edit but keeps its duration", () => {
    const view = describeToolCall(
      { toolName: "edit", input: { path: "src/a.ts", oldText: "old", newText: "new" } },
      textResult("e1", "boom", { isError: true, durationMs: 1200, details: { patch: PATCH_ONE_ONE } }),
      { cwd: "/repo", t: translate },
    );

    expect(view.status).toBe("error");
    expect(view.diffStats).toBeNull();
    expect(view.duration).toBe("1.2s");
    expect(view.panel).toEqual({
      kind: "diff",
      path: "/repo/src/a.ts",
      lines: [
        { kind: "removed", text: "old" },
        { kind: "added", text: "new" },
      ],
    });
  });
});

describe("describeToolCall text panels", () => {
  it("keeps a read's arguments out of the panel body and the copied text", () => {
    const view = describeToolCall(
      { toolName: "read", input: { path: "src/a.ts", offset: 40, limit: 20 } },
      textResult("r1", "line 40\nline 41\n"),
      { cwd: "/repo", t: translate },
    );

    expect(view.panel).toEqual({
      kind: "text",
      headerLabel: "a.ts",
      headerTitle: "/repo/src/a.ts",
      headerSub: null,
      body: "line 40\nline 41\n",
      bodyEmpty: false,
    });
    expect(view.copyText).toBe("line 40\nline 41\n");
    expect(view.copyText).not.toContain("offset");
  });

  it("puts the subagent's name and task in the header and its report in the body", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Map the panel code" } },
      textResult("s1", "# Findings\n- panels live here"),
      { t: translate },
    );

    expect(view.panel).toEqual({
      kind: "text",
      headerLabel: "explorer",
      headerTitle: null,
      headerSub: "Map the panel code",
      body: "# Findings\n- panels live here",
      bodyEmpty: false,
    });
    expect(view.copyText).toBe("# Findings\n- panels live here");
    expect(view.copyText).not.toContain("Map the panel code");
  });

  it("leaves the subagent header without a task description when there is none", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "wait", task_id: "t1" } },
      textResult("s1", "done"),
      { t: translate },
    );

    expect(view.panel).toMatchObject({ kind: "text", headerLabel: "t1", headerSub: null, body: "done" });
  });

  it("marks an empty text body without dropping the copied text", () => {
    const view = describeToolCall(
      { toolName: "read", input: { path: "src/empty.ts" } },
      textResult("r1", "(no output)"),
      { cwd: "/repo", t: translate },
    );

    expect(view.panel).toMatchObject({ kind: "text", headerLabel: "empty.ts", body: "(no output)", bodyEmpty: true });
    expect(view.copyText).toBe("(no output)");
  });
});

describe("describeToolCall json panels", () => {
  it("carries the params and the result of an unknown tool", () => {
    const view = describeToolCall(
      { toolName: "web_fetch", input: { url: "https://example.com" } },
      textResult("u1", "<html>ok</html>"),
      { t: translate },
    );

    expect(view.panel).toEqual({
      kind: "json",
      body: JSON.stringify({ url: "https://example.com" }, null, 2),
      result: "<html>ok</html>",
      resultEmpty: false,
    });
    expect(view.copyText).toBe(JSON.stringify({ url: "https://example.com" }, null, 2));
  });

  it("normalizes an empty and a '(no output)' result", () => {
    const blank = describeToolCall(
      { toolName: "web_fetch", input: { url: "https://example.com" } },
      textResult("u1", "   "),
      { t: translate },
    );
    expect(blank.panel).toMatchObject({ kind: "json", result: "   ", resultEmpty: true });

    const marker = describeToolCall(
      { toolName: "web_fetch", input: { url: "https://example.com" } },
      textResult("u1", "(no output)"),
      { t: translate },
    );
    expect(marker.panel).toMatchObject({ kind: "json", resultEmpty: true });
  });

  it("has no result while the tool is still running", () => {
    const view = describeToolCall(
      { toolName: "web_fetch", input: { url: "https://example.com" } },
      undefined,
      { t: translate },
    );

    expect(view.status).toBe("running");
    expect(view.panel).toEqual({
      kind: "json",
      body: JSON.stringify({ url: "https://example.com" }, null, 2),
      result: null,
      resultEmpty: false,
    });
  });
});
