import { describe, expect, it } from "vitest";
import {
  buildDiffLines,
  classifyToolCall,
  describeToolCall,
  getToolPreview,
  isToolResultEmpty,
  toolCallDiffStats,
  type ToolCallKind,
} from "@/lib/shared/tool-call-display";
import type { ToolResultMessage } from "@/lib/shared/types";

function imageBlock(data: string) {
  return {
    type: "image" as const,
    source: { type: "base64" as const, media_type: "image/png", data },
  };
}

function textResult(toolCallId: string, text: string, extra?: Partial<ToolResultMessage>): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId,
    content: [{ type: "text", text }],
    ...extra,
  };
}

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
    expect(toolCallDiffStats({ toolName: "read", input: { path: "/repo/a.ts" } }, textResult("r1", "ok"))).toBeNull();
    expect(toolCallDiffStats({ toolName: "edit", input: { path: "/repo/a.ts" } }, textResult("e1", "ok"))).toBeNull();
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
    expect(isToolResultEmpty({ role: "toolResult", toolCallId: "t1", content: [imageBlock("AAAA")] })).toBe(false);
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
    expect(isToolResultEmpty({ role: "toolResult", toolCallId: "t1", content: [] })).toBe(true);
  });
});

describe("getToolPreview for subagent actions", () => {
  it("previews each action from the input it actually reads", () => {
    expect(getToolPreview({ toolName: "subagent", input: { action: "continue", description: "Next turn" } })).toBe(
      "Next turn",
    );
    expect(getToolPreview({ toolName: "subagent", input: { action: "cancel", task_id: "t2" } })).toBe("t2");
    expect(getToolPreview({ toolName: "subagent", input: { action: "list", status: "running" } })).toBe("running");
    expect(getToolPreview({ toolName: "subagent", input: { action: "get", session_id: "s1" } })).toBe("s1");
  });

  it("previews shell calls from the description and falls back to the command's first line", () => {
    expect(
      getToolPreview({ toolName: "bash", input: { command: "pnpm test", description: "Run the test suite" } }),
    ).toBe("Run the test suite");
    expect(
      getToolPreview({ toolName: "powershell", input: { command: "Get-ChildItem", description: "List files" } }),
    ).toBe("List files");
    expect(getToolPreview({ toolName: "bash", input: { command: "git status\n  --short" } })).toBe("git status");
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
      summary: "/repo/src/a.ts",
      summaryOverflow: "start",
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

describe("describeToolCall default expansion", () => {
  it("expands only the file-mutation tools on first render", () => {
    const expandOf = (toolName: string, input: Record<string, unknown>) =>
      describeToolCall({ toolName, input }, undefined, { t: translate }).expandedByDefault;

    expect(expandOf("edit", { path: "/repo/a.ts" })).toBe(true);
    expect(expandOf("write", { path: "/repo/a.ts" })).toBe(true);
    expect(expandOf("bash", { command: "ls" })).toBe(false);
    expect(expandOf("powershell", { command: "ls" })).toBe(false);
    expect(expandOf("read", { path: "/repo/a.ts" })).toBe(false);
    expect(expandOf("grep", { pattern: "x" })).toBe(false);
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
      summary: "/repo/src/b.ts",
      summaryOverflow: "start",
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
      summary: "/repo/a.ts",
      summaryOverflow: "start",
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
    expect(buildDiffLines("edit", { edits: [null, 3, { oldText: "x" }] })).toEqual([{ kind: "removed", text: "x" }]);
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
      icon: "square-terminal",
      label: "Run command",
      summary: "Run tests",
      summaryOverflow: "end",
      summaryTitle: null,
      status: "success",
      diffStats: null,
      duration: "7.3s",
      copyText: "pnpm test\n  --watch",
    });
    expect(view.panel).toEqual({
      kind: "shell",
      cwdName: "repo",
      timeout: null,
      command: "pnpm test\n  --watch",
      language: "bash",
      output: "ok\n",
      outputEmpty: false,
      jobId: null,
    });
  });

  it("carries the bash timeout into the shell panel", () => {
    const view = describeToolCall({ toolName: "bash", input: { command: "pnpm test", timeout: 300 } }, undefined, {
      cwd: "/work/repo",
      t: translate,
    });

    expect(view.panel).toMatchObject({ kind: "shell", timeout: "300" });
  });

  it("falls back to the command's first line and marks powershell language", () => {
    const view = describeToolCall(
      { toolName: "powershell", input: { command: "Get-ChildItem\n  -Recurse" } },
      undefined,
      { t: translate },
    );

    expect(view).toMatchObject({
      icon: "square-terminal",
      label: "Run command",
      summary: "Get-ChildItem",
      status: "running",
      duration: null,
    });
    expect(view.panel).toEqual({
      kind: "shell",
      cwdName: "",
      timeout: null,
      command: "Get-ChildItem\n  -Recurse",
      language: "powershell",
      output: null,
      outputEmpty: false,
      jobId: null,
    });
  });

  it("normalizes empty and '(no output)' results", () => {
    const shell = describeToolCall({ toolName: "bash", input: { command: "true" } }, textResult("b1", "(no output)"), {
      t: translate,
    });
    expect(shell.panel).toMatchObject({ kind: "shell", outputEmpty: true, output: "(no output)" });

    const read = describeToolCall({ toolName: "read", input: { path: "/repo/a.ts" } }, textResult("r1", "   \n"), {
      t: translate,
    });
    expect(read.panel).toMatchObject({ kind: "text", bodyEmpty: true });
    expect(read.copyText).toBe("   \n");
  });
});

describe("describeToolCall subagent and unknown tools", () => {
  it("keeps a running tool in the loading state while its result is only a partial update", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } },
      { role: "toolResult", toolCallId: "s1", content: [], partial: true },
      { cwd: "/repo", t: translate },
    );

    expect(view.status).toBe("running");
    expect(view.duration).toBeNull();
    expect(view.panel).toMatchObject({ kind: "subagent", body: "", bodyEmpty: false });
  });

  it("shows a running subagent partial body instead of calling it empty", () => {
    const partial = describeToolCall(
      { toolName: "subagent", input: { action: "wait", task_id: "t1" } },
      textResult("s1", "still working", { partial: true }),
      { t: translate },
    );

    expect(partial.status).toBe("running");
    expect(partial.panel).toMatchObject({ kind: "subagent", body: "still working", bodyEmpty: false });
  });

  it("settles on success or error once the result is final", () => {
    const ok = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } },
      textResult("s1", "report"),
      { t: translate },
    );
    const failed = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } },
      textResult("s1", "boom", { isError: true }),
      { t: translate },
    );

    expect(ok.status).toBe("success");
    expect(failed.status).toBe("error");
  });

  it("labels a subagent call and shows its task in a subagent panel", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "spawn", subagent_name: "explorer", description: "Explore" } },
      textResult("s1", "report"),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "bot",
      label: "Spawn subagent",
      summary: "explorer · Explore",
      summaryTitle: null,
      status: "success",
      copyText: "report",
    });
    expect(view.panel).toEqual({
      kind: "subagent",
      headerLabel: "explorer",
      headerSub: "Explore",
      timeout: null,
      prompt: null,
      body: "report",
      bodyEmpty: false,
    });
  });

  it("reports the wait timeout in seconds for the actions that accept wait_ms", () => {
    const spawn = describeToolCall(
      {
        toolName: "subagent",
        input: { action: "spawn", subagent_name: "explorer", description: "Explore", wait_ms: 900000 },
      },
      textResult("s1", "report"),
      { t: translate },
    );
    const wait = describeToolCall(
      { toolName: "subagent", input: { action: "wait", task_id: "t1", wait_ms: 1500 } },
      textResult("s2", "report"),
      { t: translate },
    );
    const cancel = describeToolCall(
      { toolName: "subagent", input: { action: "cancel", task_id: "t1", wait_ms: 1500 } },
      textResult("s3", "report"),
      { t: translate },
    );

    expect(spawn.panel).toMatchObject({ kind: "subagent", timeout: "900" });
    expect(wait.panel).toMatchObject({ kind: "subagent", timeout: "1.5" });
    expect(cancel.panel).toMatchObject({ kind: "subagent", timeout: null });
  });

  it("carries the prompt of spawn and continue but not of the observing actions", () => {
    const spawn = describeToolCall(
      {
        toolName: "subagent",
        input: { action: "spawn", subagent_name: "explorer", description: "Explore", prompt: "Map it\n\n- a\n- b" },
      },
      textResult("s1", "report"),
      { t: translate },
    );
    const legacy = describeToolCall(
      {
        toolName: "spawn_subagent",
        input: { subagent_type: "explorer", description: "Explore", prompt: "Legacy prompt" },
      },
      textResult("s2", "report"),
      { t: translate },
    );
    const continued = describeToolCall(
      { toolName: "subagent", input: { action: "continue", session_id: "c1", prompt: "Next turn" } },
      textResult("s3", "report"),
      { t: translate },
    );

    expect(spawn.panel).toMatchObject({ kind: "subagent", prompt: "Map it\n\n- a\n- b" });
    expect(legacy.panel).toMatchObject({ kind: "subagent", prompt: "Legacy prompt" });
    expect(continued.panel).toMatchObject({ kind: "subagent", prompt: "Next turn" });

    for (const input of [
      { action: "wait", task_id: "t1" },
      { action: "cancel", task_id: "t1" },
      { action: "get", task_id: "t1" },
      { action: "list" },
      { action: "spawn", subagent_name: "explorer", description: "Explore", prompt: "   " },
    ]) {
      const view = describeToolCall({ toolName: "subagent", input }, textResult("s1", "r"), { t: translate });
      expect(view.panel).toMatchObject({ kind: "subagent", prompt: null });
    }
  });

  it("keeps the prompt out of the copied text", () => {
    const view = describeToolCall(
      {
        toolName: "subagent",
        input: { action: "spawn", subagent_name: "explorer", description: "Explore", prompt: "do the thing" },
      },
      textResult("s1", "report"),
      { t: translate },
    );

    expect(view.copyText).toBe("report");
  });

  it("labels the legacy spawn tool as a spawn", () => {
    const view = describeToolCall(
      { toolName: "spawn_subagent", input: { subagent_type: "explorer", description: "Explore" } },
      textResult("s1", "report"),
      { t: translate },
    );

    expect(view).toMatchObject({ icon: "bot", label: "Spawn subagent", summary: "explorer · Explore" });
    expect(view.panel).toMatchObject({ kind: "subagent", headerLabel: "explorer" });
  });

  it("labels each subagent action with its own verb", () => {
    const cases: Array<[string, string]> = [
      ["spawn", "Spawn subagent"],
      ["continue", "Continue subagent"],
      ["wait", "Wait for subagent"],
      ["cancel", "Cancel subagent"],
      ["get", "Get subagent messages"],
      ["list", "List subagents"],
    ];
    for (const [action, label] of cases) {
      const view = describeToolCall({ toolName: "subagent", input: { action } }, textResult("s1", "report"), {
        t: translate,
      });
      expect(view.label).toBe(label);
    }
  });

  it("falls back to the plain subagent label when the action is unknown", () => {
    const view = describeToolCall({ toolName: "subagent", input: {} }, textResult("s1", "report"), { t: translate });
    expect(view.label).toBe("Subagent");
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
    const view = describeToolCall({ toolName: "bash", input: { command: "ls" } }, undefined, { t: translate });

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
      {
        toolName: "subagent",
        input: { action: "spawn", subagent_name: "explorer", description: "Map the panel code" },
      },
      textResult("s1", "# Findings\n- panels live here"),
      { t: translate },
    );

    expect(view.panel).toEqual({
      kind: "subagent",
      headerLabel: "explorer",
      headerSub: "Map the panel code",
      timeout: null,
      prompt: null,
      body: "# Findings\n- panels live here",
      bodyEmpty: false,
    });
    expect(view.copyText).toBe("# Findings\n- panels live here");
    expect(view.copyText).not.toContain("Map the panel code");
  });

  it("shows only the observed task id for the observing actions", () => {
    const view = describeToolCall(
      { toolName: "subagent", input: { action: "wait", task_id: "t1" } },
      textResult("s1", "done"),
      { t: translate },
    );

    expect(view.panel).toMatchObject({ kind: "subagent", headerLabel: "t1", headerSub: null, body: "done" });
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

describe("describeToolCall platform tools", () => {
  it("gives celebrate, ask_user_questions and pi_work_call their own icon and label", () => {
    const cases = [
      { toolName: "celebrate", input: { style: "confetti" }, icon: "party-popper", label: "Celebrate" },
      {
        toolName: "ask_user_questions",
        input: { questions: [] },
        icon: "message-circle-question",
        label: "Ask user questions",
      },
      {
        toolName: "pi_work_call",
        input: { action: "call", name: "list_recent_sessions", arguments: {} },
        icon: "blocks",
        label: "Call platform capability",
      },
    ];
    for (const { toolName, input, icon, label } of cases) {
      const view = describeToolCall({ toolName, input }, textResult("p1", "ok", { durationMs: 100 }), { t: translate });
      expect(view).toMatchObject({ icon, label, status: "success" });
    }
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
    const view = describeToolCall({ toolName: "web_fetch", input: { url: "https://example.com" } }, undefined, {
      t: translate,
    });

    expect(view.status).toBe("running");
    expect(view.panel).toEqual({
      kind: "json",
      body: JSON.stringify({ url: "https://example.com" }, null, 2),
      result: null,
      resultEmpty: false,
    });
  });
});

const HANDOVER_NOTE = `Command still running after 120 seconds of synchronous waiting; handed off to background job job-3. Use wait_command with job_id "job-3" to read new output and get the exit code.`;

describe("describeToolCall handed-off shell cards", () => {
  it("keeps a handed-off command on the success path and surfaces its job id", () => {
    const view = describeToolCall(
      { toolName: "bash", input: { command: "pnpm build", description: "Build the app", timeout: 120 } },
      textResult("b1", `vite building...\n\n${HANDOVER_NOTE}`, { isError: false, durationMs: 120000 }),
      { cwd: "/work/repo", t: translate },
    );

    expect(view.status).toBe("success");
    expect(view.label).toBe("Run command");
    expect(view.panel).toEqual({
      kind: "shell",
      cwdName: "repo",
      timeout: "120",
      command: "pnpm build",
      language: "bash",
      output: `vite building...\n\n${HANDOVER_NOTE}`,
      outputEmpty: false,
      jobId: "job-3",
    });
  });

  it("leaves the job id empty for a command that finished inside its budget", () => {
    const view = describeToolCall({ toolName: "bash", input: { command: "pnpm lint" } }, textResult("b1", "clean"), {
      t: translate,
    });

    expect(view.panel).toMatchObject({ kind: "shell", jobId: null });
  });
});

describe("describeToolCall wait_command", () => {
  it("gives wait_command its own icon, label and job id summary", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: { job_id: "job-3", wait_ms: 30000 } },
      textResult("w1", "Background job job-3: Still running.\n\ncompiling the renderer", {
        details: { jobId: "job-3", status: "running", exitCode: null, elapsedMs: 12300 },
      }),
      { t: translate },
    );

    expect(view).toMatchObject({
      icon: "hourglass",
      label: "Wait for background job",
      summary: "job-3",
      summaryOverflow: "end",
      summaryTitle: null,
      status: "success",
      expandedByDefault: false,
    });
    expect(view.panel).toEqual({
      kind: "wait-command",
      jobId: "job-3",
      state: "running",
      exitCode: null,
      elapsed: "12s",
      output: "compiling the renderer",
      outputEmpty: false,
      fullOutputPath: null,
      jobs: [],
    });
    expect(view.copyText).toBe("compiling the renderer");
  });

  it("reports an exit code and marks a read with no new output as empty", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: { job_id: "job-3" } },
      textResult("w1", "Background job job-3: Exited with code 2.\n\n(no new output)", {
        details: { jobId: "job-3", status: "exited", exitCode: 2, elapsedMs: 3000 },
      }),
      { t: translate },
    );

    expect(view.panel).toMatchObject({
      kind: "wait-command",
      state: "exited",
      exitCode: 2,
      elapsed: "3.0s",
      outputEmpty: true,
    });
  });

  it("keeps the full output path when the increment was truncated", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: { job_id: "job-3" } },
      textResult(
        "w1",
        "Background job job-3: Still running.\n\nchunk\n\n(The new output was truncated to the first 32KB. Full output: /tmp/pi-work-job-job-3-a1b2.log)",
        { details: { jobId: "job-3", status: "running", exitCode: null, elapsedMs: 900 } },
      ),
      { t: translate },
    );

    expect(view.panel).toMatchObject({
      kind: "wait-command",
      output: "chunk",
      fullOutputPath: "/tmp/pi-work-job-job-3-a1b2.log",
    });
  });

  it("reads the job list when no job id is passed", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: {} },
      textResult(
        "w1",
        [
          "Background jobs in this session (2):",
          "- job-1  running  12s  npm test",
          "- job-2  exited (code 0)  3m2s  pnpm build",
        ].join("\n"),
      ),
      { t: translate },
    );

    expect(view).toMatchObject({
      icon: "list",
      label: "List background jobs",
      summary: "{n} background jobs",
      status: "success",
      expandedByDefault: false,
    });
    expect(view.panel).toEqual({
      kind: "wait-command",
      jobId: null,
      state: null,
      exitCode: null,
      elapsed: null,
      output: null,
      outputEmpty: false,
      fullOutputPath: null,
      jobs: [
        { jobId: "job-1", state: "running", exitCode: null, elapsed: "12s", command: "npm test" },
        { jobId: "job-2", state: "exited", exitCode: 0, elapsed: "3m2s", command: "pnpm build" },
      ],
    });
  });

  it("reads an empty job list as an empty panel", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: {} },
      textResult("w1", "No background jobs in this session."),
      { t: translate },
    );

    expect(view.panel).toMatchObject({ kind: "wait-command", jobId: null, jobs: [], output: null });
    expect(view).toMatchObject({ icon: "list", label: "List background jobs", summary: "No background jobs" });
    expect(view.status).toBe("success");
  });

  it("turns into a stop card when the call cancels the job", () => {
    const view = describeToolCall(
      { toolName: "wait_command", input: { job_id: "job-3", cancel: true } },
      textResult("w1", "Background job job-3: Cancelled (exit code 143).\n\n(no new output)", {
        details: { jobId: "job-3", status: "cancelled", exitCode: 143, elapsedMs: 5500 },
      }),
      { t: translate },
    );

    expect(view).toMatchObject({
      icon: "circle-stop",
      label: "Stop background job",
      summary: "job-3",
      status: "success",
    });
    expect(view.panel).toMatchObject({ kind: "wait-command", state: "cancelled", exitCode: 143, elapsed: "5.5s" });
  });
});

describe("getToolPreview for pi_work_call", () => {
  const preview = (input: unknown) => getToolPreview({ toolName: "pi_work_call", input });

  it("previews a search with the query it ran", () => {
    expect(preview({ action: "search", query: "notify" })).toBe("notify");
    expect(preview({ action: "search", query: "  通知  " })).toBe("通知");
    expect(preview({ action: "search", query: "scheduled task", limit: 3 })).toBe("scheduled task");
  });

  it("previews a call with the platform capability it ran", () => {
    expect(preview({ action: "call", name: "list_recent_sessions", arguments: { limit: 5 } })).toBe(
      "list_recent_sessions",
    );
  });

  it("falls back to the action name when the field that action reads is missing or unreadable", () => {
    expect(preview({ action: "search" })).toBe("search");
    expect(preview({ action: "search", query: "   " })).toBe("search");
    expect(preview({ action: "search", query: 42 })).toBe("search");
    expect(preview({ action: "call" })).toBe("call");
    expect(preview({ action: "call", name: "" })).toBe("call");
    expect(preview({ action: "call", name: 42 })).toBe("call");
    expect(preview({ action: "call", name: { nested: true } })).toBe("call");
  });

  it("previews an action it does not know by its action string", () => {
    expect(preview({ action: "something_else", name: "reminder" })).toBe("something_else");
    expect(preview({ action: "unrelated_action" })).toBe("unrelated_action");
  });

  it("does not throw on input it cannot read", () => {
    expect(preview(undefined)).toBe("");
    expect(preview(null)).toBe("");
    expect(preview("search")).toBe("");
    expect(preview({})).toBe("");
    expect(preview({ action: 42 })).toBe("42");
    expect(preview({ action: ["search"] })).toBe("search");
  });

  it("still expands into the generic parameter JSON panel", () => {
    const view = describeToolCall(
      { toolName: "pi_work_call", input: { action: "call", name: "list_recent_sessions", arguments: { limit: 5 } } },
      textResult("c1", "3 sessions"),
      { t: translate },
    );

    expect(view.summary).toBe("list_recent_sessions");
    expect(view.panel).toMatchObject({ kind: "json", result: "3 sessions", resultEmpty: false });
    expect(view.panel.kind === "json" && JSON.parse(view.panel.body)).toEqual({
      action: "call",
      name: "list_recent_sessions",
      arguments: { limit: 5 },
    });
  });
});

describe("describeToolCall for codemode", () => {
  const script = 'const data = await tools.read({ path: "a.ts" });\nreturn data;';

  it("labels the call, previews the script and projects script, output and nested calls", () => {
    const view = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script completed\nWall time 0.2 seconds\nOutput:\nfile body", {
        durationMs: 200,
        details: {
          calls: [
            { id: "c1/0", name: "read", args: '{"path":"a.ts"}', status: "ok", durationMs: 1200, cost: 0.0012 },
            {
              id: "c1/1",
              name: "bash",
              args: '{"command":"pnpm test"}',
              status: "error",
              durationMs: 340,
              error: "boom",
            },
            { id: "c1/2", name: "write", args: "{}", status: "cancelled" },
            { id: "c1/3", name: "grep", args: "{}", status: "running" },
          ],
          fullOutputPath: "/tmp/pi-codemode/out.txt",
        },
      }),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "puzzle",
      label: "Codemode",
      summary: 'const data = await tools.read({ path: "a.ts" });',
      status: "success",
      duration: "200ms",
      copyText: script,
      expandedByDefault: false,
    });
    expect(view.panel).toEqual({
      kind: "codemode",
      script,
      result: "Script completed\nWall time 0.2 seconds\nOutput:\nfile body",
      resultEmpty: false,
      fullOutputPath: "/tmp/pi-codemode/out.txt",
      calls: [
        {
          id: "c1/0",
          name: "read",
          args: '{"path":"a.ts"}',
          status: "ok",
          duration: "1.2s",
          error: null,
          cost: "$0.0012",
        },
        {
          id: "c1/1",
          name: "bash",
          args: '{"command":"pnpm test"}',
          status: "error",
          duration: "340ms",
          error: "boom",
          cost: null,
        },
        {
          id: "c1/2",
          name: "write",
          args: "{}",
          status: "cancelled",
          duration: null,
          error: null,
          cost: null,
        },
        {
          id: "c1/3",
          name: "grep",
          args: "{}",
          status: "running",
          duration: null,
          error: null,
          cost: null,
        },
      ],
    });
  });

  it("keeps partial output and reports errored or running scripts", () => {
    const failed = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script failed\nOutput:\npartial line\nScript error:\nError: boom", {
        isError: true,
        details: { calls: [] },
      }),
      { t: translate },
    );
    expect(failed).toMatchObject({ status: "error", summary: 'const data = await tools.read({ path: "a.ts" });' });
    expect(failed.panel).toMatchObject({
      kind: "codemode",
      result: "Script failed\nOutput:\npartial line\nScript error:\nError: boom",
      resultEmpty: false,
      fullOutputPath: null,
      calls: [],
    });

    const running = describeToolCall(
      { toolName: "codemode", input: { code: 'await tools.bash({ command: "sleep 1" });' } },
      undefined,
      { t: translate },
    );
    expect(running).toMatchObject({ status: "running", duration: null });
    expect(running.panel).toMatchObject({ kind: "codemode", result: null, resultEmpty: false, calls: [] });
  });

  it("flags empty script output", () => {
    const view = describeToolCall(
      { toolName: "codemode", input: { code: "return undefined;" } },
      textResult("c1", "(no output)"),
      { t: translate },
    );
    expect(view.panel).toMatchObject({ kind: "codemode", result: "(no output)", resultEmpty: true });
  });

  it("drops malformed nested calls and normalizes optional fields", () => {
    const view = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script completed", {
        details: {
          calls: [
            null,
            3,
            {},
            { name: "  " },
            { id: 7, name: "read", args: { path: "a.ts" }, status: "odd", durationMs: -1, cost: Number.NaN },
            { id: "c1/1", name: "grep", args: ["a"], status: "ok", durationMs: 42, error: 9 },
          ],
          fullOutputPath: "   ",
        },
      }),
      { t: translate },
    );

    expect(view.panel).toMatchObject({
      kind: "codemode",
      fullOutputPath: null,
      calls: [
        {
          id: "",
          name: "read",
          args: '{"path":"a.ts"}',
          status: "ok",
          duration: null,
          error: null,
          cost: null,
        },
        {
          id: "c1/1",
          name: "grep",
          args: '["a"]',
          status: "ok",
          duration: "42ms",
          error: null,
          cost: null,
        },
      ],
    });

    const missing = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script completed", { details: { calls: "nope", fullOutputPath: 42 } }),
      { t: translate },
    );
    expect(missing.panel).toMatchObject({ kind: "codemode", fullOutputPath: null, calls: [] });
  });

  it("falls back to the outer result status for malformed nested statuses", () => {
    const failed = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script failed", {
        isError: true,
        details: { calls: [{ name: "read", args: "{}", status: "odd" }] },
      }),
      { t: translate },
    );
    expect(failed.panel).toMatchObject({ kind: "codemode", calls: [{ name: "read", status: "error" }] });
  });

  it("truncates object-form nested args to the preview length", () => {
    const view = describeToolCall(
      { toolName: "codemode", input: { code: script } },
      textResult("c1", "Script completed", {
        details: { calls: [{ name: "read", args: { path: "a".repeat(200) }, status: "ok" }] },
      }),
      { t: translate },
    );
    const longArgs = (view.panel as Extract<typeof view.panel, { kind: "codemode" }>).calls[0].args;
    expect(longArgs).toBe(JSON.stringify({ path: "a".repeat(200) }).slice(0, 80));
    expect(longArgs).toHaveLength(80);
  });

  it("previews the first non-empty line of the script", () => {
    expect(getToolPreview({ toolName: "codemode", input: { code: "\n  const total = 1;  \nreturn total;" } })).toBe(
      "const total = 1;",
    );
    expect(getToolPreview({ toolName: "codemode", input: { code: "   " } })).toBe("");
  });
});

describe("describeToolCall for tool_search", () => {
  const text = [
    "Loaded 2 tools. They are available from your next call:",
    "- mcp__notes__create: Create a note in the notes store",
    "- lazy_docs: Look up documentation pages",
  ].join("\n");

  it("labels the call, previews the query and projects the loaded tools and result", () => {
    const view = describeToolCall(
      { toolName: "tool_search", input: { query: "note tools", limit: 2 } },
      textResult("s1", text, { durationMs: 120, details: { loaded: ["mcp__notes__create", "lazy_docs"] } }),
      { cwd: "/repo", t: translate },
    );

    expect(view).toMatchObject({
      icon: "search",
      label: "Tool search",
      summary: "note tools",
      status: "success",
      duration: "120ms",
      copyText: text,
      expandedByDefault: false,
    });
    expect(view.panel).toEqual({
      kind: "tool-search",
      query: "note tools",
      loaded: ["mcp__notes__create", "lazy_docs"],
      result: text,
      resultEmpty: false,
    });
  });

  it("reports no matching tools without inventing a loaded list", () => {
    const view = describeToolCall(
      { toolName: "tool_search", input: { query: "zzzz-unrelated" } },
      textResult("s1", "No matching tools found.", { details: { loaded: [] } }),
      { t: translate },
    );

    expect(view.panel).toEqual({
      kind: "tool-search",
      query: "zzzz-unrelated",
      loaded: [],
      result: "No matching tools found.",
      resultEmpty: false,
    });
  });

  it("drops malformed loaded entries and keeps the result visible on errors", () => {
    const errored = describeToolCall(
      { toolName: "tool_search", input: { query: "notes" } },
      textResult("s1", "boom", {
        isError: true,
        details: { loaded: ["notes_read", 3, "", null, "  ", "notes_write"] },
      }),
      { t: translate },
    );
    expect(errored).toMatchObject({ status: "error", copyText: "boom" });
    expect(errored.panel).toMatchObject({
      kind: "tool-search",
      loaded: ["notes_read", "notes_write"],
      result: "boom",
      resultEmpty: false,
    });

    const malformed = describeToolCall(
      { toolName: "tool_search", input: { query: "notes" } },
      textResult("s1", "Loaded 1 tool.", { details: { loaded: "notes_read" } }),
      { t: translate },
    );
    expect(malformed.panel).toMatchObject({ kind: "tool-search", loaded: [] });

    const missing = describeToolCall(
      { toolName: "tool_search", input: { query: "notes" } },
      textResult("s1", "Loaded 1 tool."),
      { t: translate },
    );
    expect(missing.panel).toMatchObject({ kind: "tool-search", loaded: [] });
  });

  it("reports a running search with no result yet", () => {
    const running = describeToolCall({ toolName: "tool_search", input: { query: "notes" } }, undefined, {
      t: translate,
    });
    expect(running).toMatchObject({ status: "running", duration: null, copyText: "" });
    expect(running.panel).toMatchObject({
      kind: "tool-search",
      query: "notes",
      loaded: [],
      result: null,
      resultEmpty: false,
    });
  });

  it("previews the trimmed query", () => {
    expect(getToolPreview({ toolName: "tool_search", input: { query: "  notes  ", limit: 2 } })).toBe("notes");
    expect(getToolPreview({ toolName: "tool_search", input: { limit: 2 } })).toBe("");
    expect(getToolPreview({ toolName: "tool_search", input: { query: 42 } })).toBe("");
  });
});
