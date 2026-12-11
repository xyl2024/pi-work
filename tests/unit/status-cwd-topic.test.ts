import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStatusBroadcaster } from "@/lib/server/status-stream/broadcaster";
import { createStatusSources } from "@/lib/server/status-stream/sources";
import { notifyStatus, onStatusChange } from "@/lib/server/status-stream/events";
import { forgetWorktreeSignals, signalWorktreeMutations } from "@/lib/server/status-stream/worktree";
import { cwdTopic, type CwdStatusFrame, type StatusFrame } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

let root: string;
let repo: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: repo, stdio: "ignore" });
}

function addUntracked(name: string): void {
  writeFileSync(join(repo, name), "hello\n");
}

function editCall(id: string) {
  return [
    { type: "tool_execution_start" as const, toolCallId: id, toolName: "edit", args: { path: "a.txt" } },
    { type: "tool_execution_end" as const, toolCallId: id, toolName: "edit", result: null, isError: false },
  ];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "status-cwd-topic-"));
  repo = join(root, "repo");
  mkdirSync(repo);
  git(["init"]);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("cwd status source", () => {
  it("reports the git summary of the directory it was opened for", async () => {
    addUntracked("a.txt");
    const source = createStatusSources()(cwdTopic(repo));

    const status = (await source.snapshot()) as CwdStatus;

    expect(status.git.changedFiles).toBe(1);
    expect(status.git.additions).toBe(1);
    expect(typeof status.git.branch).toBe("string");
  });

  it("recounts right after the change signal instead of serving the cached summary", async () => {
    const topic = cwdTopic(repo);
    const source = createStatusSources()(topic);
    const onChange = vi.fn();
    source.subscribe(onChange);

    expect((((await source.snapshot()) as CwdStatus).git.changedFiles)).toBe(0);

    addUntracked("a.txt");
    notifyStatus(topic);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect((((await source.snapshot()) as CwdStatus).git.changedFiles)).toBe(1);
    source.dispose();
  });
});

describe("worktree mutation signal", () => {
  it("notifies the topic of the session cwd when an editing tool finishes", () => {
    const topic = cwdTopic(repo);
    const onChange = vi.fn();
    const subscribe = onStatusChange(topic, onChange);
    const [start, end] = editCall("call-1");

    signalWorktreeMutations("session-1", repo, start);
    expect(onChange).not.toHaveBeenCalled();

    signalWorktreeMutations("session-1", repo, end);
    expect(onChange).toHaveBeenCalledTimes(1);

    subscribe();
    forgetWorktreeSignals("session-1");
  });

  it("notifies for a bash command that mentions git and stays quiet otherwise", () => {
    const onChange = vi.fn();
    const unsubscribe = onStatusChange(cwdTopic(repo), onChange);

    signalWorktreeMutations("session-1", repo, {
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "bash",
      args: { command: "ls -la" },
    });
    signalWorktreeMutations("session-1", repo, {
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "bash",
      result: null,
      isError: false,
    });
    expect(onChange).not.toHaveBeenCalled();

    signalWorktreeMutations("session-1", repo, {
      type: "tool_execution_start",
      toolCallId: "call-2",
      toolName: "bash",
      args: { command: "git commit -m wip" },
    });
    signalWorktreeMutations("session-1", repo, {
      type: "tool_execution_end",
      toolCallId: "call-2",
      toolName: "bash",
      result: null,
      isError: false,
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    forgetWorktreeSignals("session-1");
  });

  it("stays quiet when the session has no cwd", () => {
    const onChange = vi.fn();
    const unsubscribe = onStatusChange(cwdTopic(repo), onChange);
    const [, end] = editCall("call-1");

    signalWorktreeMutations("session-1", null, end);

    expect(onChange).not.toHaveBeenCalled();
    unsubscribe();
    forgetWorktreeSignals("session-1");
  });
});

describe("cwd topic frames", () => {
  it("pushes the summary as the first frame and again once the worktree changes", async () => {
    const topic = cwdTopic(repo);
    const broadcaster = createStatusBroadcaster(createStatusSources());
    const frames: StatusFrame[] = [];
    const unsubscribe = broadcaster.subscribe([topic], (frame) => frames.push(frame));

    await vi.waitFor(() => expect(frames).toHaveLength(1));
    expect(cwdFrame(frames[0]).status.git.changedFiles).toBe(0);

    addUntracked("a.txt");
    const [start, end] = editCall("call-1");
    signalWorktreeMutations("session-1", repo, start);
    signalWorktreeMutations("session-1", repo, end);

    await vi.waitFor(() => expect(frames).toHaveLength(2));
    expect(cwdFrame(frames[1]).status.git.changedFiles).toBe(1);
    expect(cwdFrame(frames[1]).revision).toBeGreaterThan(cwdFrame(frames[0]).revision);

    unsubscribe();
    forgetWorktreeSignals("session-1");
  });
});

function cwdFrame(frame: StatusFrame): CwdStatusFrame {
  if (frame.type !== "cwd") throw new Error(`unexpected frame type ${frame.type}`);
  return frame;
}
