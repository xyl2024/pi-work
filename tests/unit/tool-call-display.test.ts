import { describe, expect, it } from "vitest";
import {
  classifyToolCall,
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
