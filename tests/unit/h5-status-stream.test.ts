import { describe, expect, it } from "vitest";

import { createH5StatusStream, h5StatusEventsPath, h5StatusStream } from "@/lib/client/h5-status-stream";
import type { StatusStreamHandlers, StatusStreamTransport } from "@/lib/client/status-stream";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

const GIT_SUMMARY = { branch: "main", changedFiles: 2, additions: 5, deletions: 1 };

function fakeTransport() {
  const opened: Array<{ topics: readonly string[]; handlers: StatusStreamHandlers }> = [];
  const transport: StatusStreamTransport = {
    open(topics, handlers) {
      opened.push({ topics, handlers });
      return () => {};
    },
  };
  return {
    transport,
    opened,
    push(status: CwdStatus): void {
      opened[0].handlers.onFrame({ type: "cwd", topic: cwdTopic("/work/demo"), revision: 1, status });
    },
  };
}

describe("h5 status stream endpoint", () => {
  it("declares the topics on the h5 endpoint so the slug carries the credentials", () => {
    expect(h5StatusEventsPath("slug-1", [cwdTopic("/work/demo")])).toBe(
      `/api/h5/slug-1/status-events?topics=${encodeURIComponent("cwd:/work/demo")}`,
    );
  });

  it("keeps the topic order the status stream declares", () => {
    expect(h5StatusEventsPath("slug-1", ["session", "global"])).toBe(
      "/api/h5/slug-1/status-events?topics=global&topics=session",
    );
  });
});

describe("h5 status stream store", () => {
  it("subscribes the cwd topic on the h5 endpoint and surfaces the pushed git summary", () => {
    const fake = fakeTransport();
    const store = createH5StatusStream("slug-1", fake.transport);

    const unsubscribe = store.subscribe(cwdTopic("/work/demo"), () => {});
    fake.push({ git: GIT_SUMMARY, jobs: {} });

    expect(fake.opened[0].topics).toEqual([cwdTopic("/work/demo")]);
    expect(store.getSnapshot<CwdStatus>(cwdTopic("/work/demo"))).toEqual({ git: GIT_SUMMARY, jobs: {} });

    unsubscribe();
  });

  it("gives one connection per slug", () => {
    const created = h5StatusStream("slug-1");

    expect(h5StatusStream("slug-1")).toBe(created);
    expect(h5StatusStream("slug-2")).not.toBe(created);
  });
});
