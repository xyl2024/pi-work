import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bindMotherLink } from "@/lib/server/agent-host/action-client";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import { backgroundJobsOfCwd, clearBackgroundJobs } from "@/lib/server/background-jobs-status";
import { onStatusChange } from "@/lib/server/status-stream/events";
import { cwdTopic } from "@/lib/shared/status-stream";
import { createMemoryLinkPair, type AgentHostLinkPair } from "./support/agent-host-memory-link";

const roots: string[] = [];
const sessions: string[] = [];
const pairs: AgentHostLinkPair[] = [];

function temporaryDirectory(): string {
  const root = mkdtempSync(join(tmpdir(), "background-jobs-signal-"));
  roots.push(root);
  return root;
}

function sessionId(label: string): string {
  const id = `background-jobs-signal-${label}`;
  sessions.push(id);
  return id;
}

afterEach(() => {
  bindMotherLink(null);
  for (const pair of pairs.splice(0)) pair.close();
  for (const id of sessions.splice(0)) getBackgroundShellJobs().killSessionJobs(id);
  clearBackgroundJobs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("background job change signals", () => {
  it("goes over the host link as a global frame when the host process runs the job", async () => {
    const cwd = temporaryDirectory();
    const session = sessionId("hosted");
    const pair = createMemoryLinkPair();
    pairs.push(pair);
    const frames: unknown[] = [];
    pair.mother.onFrame((frame) => frames.push(frame));
    bindMotherLink(pair.host);

    const job = getBackgroundShellJobs().registerJob({ sessionId: session, command: "npm run build", cwd });

    await vi.waitFor(() =>
      expect(frames).toEqual([
        {
          type: "global_status",
          signal: "background_jobs",
          at: expect.any(Number),
          backgroundJobs: {
            sessionId: session,
            cwd,
            jobs: [expect.objectContaining({ jobId: job.id, command: "npm run build", status: "running" })],
          },
        },
      ]),
    );
    expect(backgroundJobsOfCwd(cwd)).toEqual({});
  });

  it("lands on the cwd topic directly when this process runs the job", () => {
    const cwd = temporaryDirectory();
    const session = sessionId("local");
    const changed = vi.fn();
    const unsubscribe = onStatusChange(cwdTopic(cwd), changed);
    try {
      const job = getBackgroundShellJobs().registerJob({ sessionId: session, command: "make", cwd });

      expect(changed).toHaveBeenCalledTimes(1);
      expect(backgroundJobsOfCwd(cwd)).toEqual({
        [session]: [expect.objectContaining({ jobId: job.id, command: "make" })],
      });

      job.markExited(1);
      expect(changed).toHaveBeenCalledTimes(2);
      expect(backgroundJobsOfCwd(cwd)[session][0]).toMatchObject({ status: "exited", exitCode: 1 });
    } finally {
      unsubscribe();
    }
  });

  it("empties the cwd topic once the jobs are gone", () => {
    const cwd = temporaryDirectory();
    const session = sessionId("cleared");
    getBackgroundShellJobs().registerJob({ sessionId: session, command: "make", cwd });
    const changed = vi.fn();
    const unsubscribe = onStatusChange(cwdTopic(cwd), changed);
    try {
      clearBackgroundJobs();

      expect(changed).toHaveBeenCalledTimes(1);
      expect(backgroundJobsOfCwd(cwd)).toEqual({});
    } finally {
      unsubscribe();
    }
  });
});
