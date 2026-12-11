import { describe, expect, it } from "vitest";

import { createWorktreeMutationWatch, worktreeMutationOf } from "@/lib/shared/git-invalidation";

describe("worktree mutation judgement", () => {
  it("treats the editing tools as a worktree change", () => {
    expect(worktreeMutationOf("edit", { path: "a.ts" })).toBe("refresh");
    expect(worktreeMutationOf("write", { path: "a.ts", content: "" })).toBe("refresh");
  });

  it("treats a bash command that mentions git as a forced change", () => {
    expect(worktreeMutationOf("bash", { command: "git commit -m wip" })).toBe("force");
    expect(worktreeMutationOf("bash", { command: "cd sub && git status" })).toBe("force");
  });

  it("leaves the worktree alone for everything else", () => {
    expect(worktreeMutationOf("bash", { command: "ls -la" })).toBe("none");
    expect(worktreeMutationOf("bash", { command: "echo gitignore" })).toBe("none");
    expect(worktreeMutationOf("bash", {})).toBe("none");
    expect(worktreeMutationOf("bash", null)).toBe("none");
    expect(worktreeMutationOf("read", { path: "a.ts" })).toBe("none");
    expect(worktreeMutationOf(undefined, undefined)).toBe("none");
  });
});

describe("worktree mutation watch", () => {
  it("stays quiet until the call finishes", () => {
    const watch = createWorktreeMutationWatch();

    expect(
      watch.observe({
        type: "tool_execution_start",
        toolCallId: "call-1",
        toolName: "edit",
        args: { path: "a.ts" },
      }),
    ).toBe("none");
  });

  it("judges a bash call from the args recorded at start", () => {
    const watch = createWorktreeMutationWatch();

    watch.observe({
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "bash",
      args: { command: "git commit -m wip" },
    });

    expect(
      watch.observe({
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "bash",
        result: null,
        isError: false,
      }),
    ).toBe("force");
  });

  it("judges each call once and forgets it afterwards", () => {
    const watch = createWorktreeMutationWatch();
    watch.observe({
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "write",
      args: { path: "a.ts" },
    });

    expect(
      watch.observe({
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "write",
        result: null,
        isError: false,
      }),
    ).toBe("refresh");

    expect(
      watch.observe({
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "write",
        result: null,
        isError: false,
      }),
    ).toBe("none");
  });

  it("ignores a call it never saw start", () => {
    const watch = createWorktreeMutationWatch();

    expect(
      watch.observe({
        type: "tool_execution_end",
        toolCallId: "call-9",
        toolName: "edit",
        result: null,
        isError: false,
      }),
    ).toBe("none");
  });

  it("passes over the events it has nothing to say about", () => {
    const watch = createWorktreeMutationWatch();

    expect(watch.observe({ type: "agent_start" })).toBe("none");
    expect(watch.observe({ type: "message_end", message: { role: "assistant" } })).toBe("none");
  });
});
