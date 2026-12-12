import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { BackgroundJobView } from "@/lib/shared/background-jobs";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

let cwdStatus: CwdStatus | undefined;

vi.mock("@/lib/client/status-stream-hooks", () => ({
  useCwdStatus: () => cwdStatus,
  useGlobalStatus: () => undefined,
  useSessionStatus: () => undefined,
  useStatusStreamConnection: () => "live",
}));

const { BackgroundJobsButton } = await import("@/components/chat/BackgroundJobsButton");
const { I18nProvider } = await import("@/hooks/useI18n");

function job(overrides: Partial<BackgroundJobView> = {}): BackgroundJobView {
  return {
    jobId: "job-1",
    command: "npm run build",
    cwd: "/repo",
    status: "running",
    exitCode: null,
    startedAt: 1_000,
    endedAt: null,
    output: "",
    outputTruncated: false,
    ...overrides,
  };
}

function statusWithJobs(jobs: CwdStatus["jobs"]): CwdStatus {
  return { git: { branch: "main", changedFiles: 0, additions: 0, deletions: 0 }, jobs };
}

function render(sessionId: string): string {
  return renderToStaticMarkup(
    createElement(I18nProvider, null, createElement(BackgroundJobsButton, { sessionId, cwd: "/repo" })),
  );
}

describe("background jobs button", () => {
  it("shows the pushed job count of the session it belongs to", () => {
    cwdStatus = statusWithJobs({ "session-1": [job(), job({ jobId: "job-2" })], "session-2": [job()] });

    const markup = render("session-1");

    expect(markup).toContain(">2<");
    expect(markup).toContain("data-attention-pulse");
  });

  it("ignores the jobs of other sessions in the same cwd", () => {
    cwdStatus = statusWithJobs({ "session-2": [job()] });

    const markup = render("session-1");

    expect(markup).not.toContain("data-attention-pulse");
  });

  it("counts the running jobs the way the button decides to show itself", () => {
    cwdStatus = statusWithJobs({
      "session-1": [job(), job({ jobId: "job-2", status: "exited", exitCode: 0, endedAt: 2_000 })],
    });

    const markup = render("session-1");

    expect(markup).toContain(">1<");
    expect(markup).toContain("Background jobs (1)");
    expect(markup).toContain("data-attention-pulse");
  });

  it("counts no job once every job of the session has ended", () => {
    cwdStatus = statusWithJobs({ "session-1": [job({ status: "exited", exitCode: 0, endedAt: 2_000 })] });

    const markup = render("session-1");

    expect(markup).toContain("Background jobs (0)");
    expect(markup).not.toContain("data-attention-pulse");
  });

  it("carries the count in its accessible name", () => {
    cwdStatus = statusWithJobs({ "session-1": [job(), job({ jobId: "job-2" })] });

    expect(render("session-1")).toContain("Background jobs (2)");
  });

  it("draws no count while the session has no job", () => {
    cwdStatus = statusWithJobs({});

    const markup = render("session-1");

    expect(markup).toContain("Background jobs (0)");
    expect(markup).not.toContain("data-attention-pulse");
  });

  it("never asks the server for the list itself", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    cwdStatus = statusWithJobs({ "session-1": [job()] });

    render("session-1");

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
