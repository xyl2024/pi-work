import { afterAll, describe, expect, it } from "vitest";
import { BackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import { readBackgroundJobViews } from "@/lib/server/background-jobs-view";
import { BACKGROUND_JOB_VIEW_LIMIT } from "@/lib/shared/background-jobs";

const jobs = new BackgroundShellJobs();
const sessions: string[] = [];

afterAll(() => {
  for (const sessionId of sessions) jobs.killSessionJobs(sessionId);
});

function sessionId(label: string): string {
  const id = `background-jobs-view-${label}`;
  sessions.push(id);
  return id;
}

function register(session: string, command: string) {
  return jobs.registerJob({ sessionId: session, command, cwd: "/tmp" });
}

describe("background job views", () => {
  it("hands the command, status and output of every job in the session to the ui", () => {
    const session = sessionId("list");
    const job = register(session, "npm run build");
    job.append(Buffer.from("building\n"));

    const views = readBackgroundJobViews(session, { jobs });

    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({
      jobId: job.id,
      command: "npm run build",
      cwd: "/tmp",
      status: "running",
      exitCode: null,
      output: "building\n",
      outputTruncated: false,
    });
    expect(views[0].endedAt).toBeNull();
  });

  it("puts the most recent handover first", () => {
    const session = sessionId("order");
    const first = register(session, "first");
    const second = register(session, "second");

    expect(readBackgroundJobViews(session, { jobs }).map((view) => view.jobId)).toEqual([second.id, first.id]);
  });

  it("reports the exit and how long the job ran once it ends", () => {
    const session = sessionId("exited");
    const job = register(session, "false");
    job.markExited(1);

    const [view] = readBackgroundJobViews(session, { jobs });

    expect(view.status).toBe("exited");
    expect(view.exitCode).toBe(1);
    expect(view.endedAt).toBeGreaterThanOrEqual(view.startedAt);
  });

  it("caps the list at the newest jobs the ui can show", () => {
    const session = sessionId("limit");
    const ids: string[] = [];
    for (let index = 0; index < BACKGROUND_JOB_VIEW_LIMIT + 3; index += 1) {
      const job = register(session, `job ${index}`);
      job.markExited(0);
      ids.push(job.id);
    }

    const views = readBackgroundJobViews(session, { jobs });

    expect(views).toHaveLength(BACKGROUND_JOB_VIEW_LIMIT);
    expect(views.map((view) => view.jobId)).toEqual(ids.reverse().slice(0, BACKGROUND_JOB_VIEW_LIMIT));
  });

  it("keeps only the tail of a long output and says it truncated", () => {
    const session = sessionId("tail");
    const job = register(session, "yes");
    job.append(Buffer.from("a".repeat(4096) + "TAIL"));

    const [view] = readBackgroundJobViews(session, { jobs, maxOutputBytes: 1024 });

    expect(view.outputTruncated).toBe(true);
    expect(view.output.length).toBeLessThanOrEqual(1024);
    expect(view.output.endsWith("TAIL")).toBe(true);
  });

  it("does not consume what wait_command still has to read", () => {
    const session = sessionId("cursor");
    const job = register(session, "make");
    job.append(Buffer.from("compiled\n"));

    readBackgroundJobViews(session, { jobs });

    expect(job.takeUnreadIncrement().text).toBe("compiled\n");
  });

  it("never shows another session's jobs", () => {
    const mine = sessionId("mine");
    const other = sessionId("other");
    register(mine, "mine");
    register(other, "other");

    expect(readBackgroundJobViews(mine, { jobs }).map((view) => view.command)).toEqual(["mine"]);
  });

  it("returns nothing for a session that never handed a command off", () => {
    expect(readBackgroundJobViews("background-jobs-view-never", { jobs })).toEqual([]);
  });
});
