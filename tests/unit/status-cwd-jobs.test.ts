import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";

import {
  createAgentHostSupervisor,
  type AgentHostChildProcess,
  type AgentHostSupervisor,
} from "@/lib/server/agent-host/supervisor";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import { createStatusBroadcaster } from "@/lib/server/status-stream/broadcaster";
import { createStatusSources } from "@/lib/server/status-stream/sources";
import { encodeAgentHostFrame, type AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import { BACKGROUND_JOB_OUTPUT_TAIL_BYTES, type BackgroundJobView } from "@/lib/shared/background-jobs";
import { cwdTopic, type CwdStatusFrame, type StatusFrame } from "@/lib/shared/status-stream";

const roots: string[] = [];
const supervisors: AgentHostSupervisor[] = [];
const sessions: string[] = [];

function temporaryDirectory(): string {
  const root = mkdtempSync(join(tmpdir(), "status-cwd-jobs-"));
  roots.push(root);
  return root;
}

function sessionId(label: string): string {
  const id = `status-cwd-jobs-${label}`;
  sessions.push(id);
  return id;
}

afterEach(() => {
  for (const supervisor of supervisors.splice(0)) supervisor.shutdown();
  for (const id of sessions.splice(0)) getBackgroundShellJobs().killSessionJobs(id);
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface FakeHost {
  child: AgentHostChildProcess;
  host: PassThrough;
}

function fakeHost(): FakeHost {
  const host = new PassThrough();
  return {
    host,
    child: {
      stdin: new PassThrough(),
      stdout: host,
      stderr: null,
      kill: () => true,
      once: () => {},
    },
  };
}

function startSupervisor(child: AgentHostChildProcess): AgentHostSupervisor {
  const supervisor = createAgentHostSupervisor({
    launch: () => ({
      ok: true,
      launch: {
        file: process.execPath,
        args: [],
        cwd: process.cwd(),
        env: process.env,
        fromSource: false,
      },
    }),
    spawnHost: () => child,
    gracefulMs: 10,
  });
  supervisors.push(supervisor);
  supervisor.link();
  return supervisor;
}

function sendToMother(host: PassThrough, frame: AgentHostFrame): void {
  host.write(`${encodeAgentHostFrame(frame)}\n`);
}

function subscribeCwd(cwd: string): { frames: StatusFrame[]; unsubscribe: () => void } {
  const broadcaster = createStatusBroadcaster(createStatusSources());
  const frames: StatusFrame[] = [];
  return { frames, unsubscribe: broadcaster.subscribe([cwdTopic(cwd)], (frame) => frames.push(frame)) };
}

async function nextCwdFrame(frames: StatusFrame[], from: number): Promise<CwdStatusFrame> {
  const deadline = Date.now() + 5000;
  while (frames.length <= from && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const frame = frames[from];
  if (!frame) throw new Error("the cwd topic never pushed a frame");
  if (frame.type !== "cwd") throw new Error(`unexpected frame type ${frame.type}`);
  return frame;
}

function viewOf(overrides: Partial<BackgroundJobView> = {}): BackgroundJobView {
  return {
    jobId: "job-1",
    command: "npm run build",
    cwd: "/tmp",
    status: "running",
    exitCode: null,
    startedAt: 1_000,
    endedAt: null,
    output: "",
    outputTruncated: false,
    ...overrides,
  };
}

describe("background jobs on the cwd topic", () => {
  it("carries the jobs of the session that runs them, grouped by session id", async () => {
    const cwd = temporaryDirectory();
    const session = sessionId("grouped");
    const other = sessionId("other");
    const first = getBackgroundShellJobs().registerJob({ sessionId: session, command: "npm run build", cwd });
    first.append(Buffer.from("building\n"));
    const second = getBackgroundShellJobs().registerJob({ sessionId: other, command: "make", cwd });
    first.markExited(0);

    const { frames, unsubscribe } = subscribeCwd(cwd);
    try {
      const snapshot = await nextCwdFrame(frames, 0);

      expect(Object.keys(snapshot.status.jobs).sort()).toEqual([other, session].sort());
      expect(snapshot.status.jobs[session]).toEqual([
        expect.objectContaining({
          jobId: first.id,
          command: "npm run build",
          cwd,
          output: "building\n",
        }),
      ]);
      expect(snapshot.status.jobs[other]).toEqual([expect.objectContaining({ jobId: second.id })]);
    } finally {
      unsubscribe();
    }
  });

  it("republishes when a job starts, changes status and ends, and drops the session once its jobs are gone", async () => {
    const cwd = temporaryDirectory();
    const session = sessionId("lifecycle");
    const { frames, unsubscribe } = subscribeCwd(cwd);
    try {
      const empty = await nextCwdFrame(frames, 0);
      expect(empty.status.jobs).toEqual({});

      const job = getBackgroundShellJobs().registerJob({ sessionId: session, command: "sleep 30", cwd });
      const started = await nextCwdFrame(frames, 1);
      expect(started.status.jobs[session].map((view) => view.status)).toEqual(["running"]);

      job.markExited(0);
      const ended = await nextCwdFrame(frames, 2);
      expect(ended.status.jobs[session][0]).toMatchObject({ status: "exited", exitCode: 0 });
      expect(ended.revision).toBeGreaterThan(started.revision);

      getBackgroundShellJobs().killSessionJobs(session);
      const dropped = await nextCwdFrame(frames, 3);
      expect(dropped.status.jobs).toEqual({});
      expect(dropped.revision).toBeGreaterThan(ended.revision);
    } finally {
      unsubscribe();
    }
  });

  it("pushes only the output tail instead of the whole output", async () => {
    const cwd = temporaryDirectory();
    const session = sessionId("tail");
    const job = getBackgroundShellJobs().registerJob({ sessionId: session, command: "yes", cwd });
    job.append(Buffer.from(`${"a".repeat(BACKGROUND_JOB_OUTPUT_TAIL_BYTES * 2)}TAIL`));
    job.markExited(0);

    const { frames, unsubscribe } = subscribeCwd(cwd);
    try {
      const snapshot = await nextCwdFrame(frames, 0);
      const view = snapshot.status.jobs[session][0];

      expect(view.outputTruncated).toBe(true);
      expect(view.output.length).toBeLessThanOrEqual(BACKGROUND_JOB_OUTPUT_TAIL_BYTES);
      expect(view.output.endsWith("TAIL")).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it("shows the jobs the agent host pushes", async () => {
    const cwd = temporaryDirectory();
    const { child, host } = fakeHost();
    startSupervisor(child);
    const { frames, unsubscribe } = subscribeCwd(cwd);
    try {
      await nextCwdFrame(frames, 0);

      const pushed = viewOf({ cwd });
      sendToMother(host, {
        type: "global_status",
        signal: "background_jobs",
        at: Date.now(),
        backgroundJobs: { sessionId: "host-session", cwd, jobs: [pushed] },
      });

      const frame = await nextCwdFrame(frames, 1);
      expect(frame.status.jobs).toEqual({ "host-session": [pushed] });
    } finally {
      unsubscribe();
    }
  });
});
