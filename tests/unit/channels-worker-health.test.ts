import { describe, expect, it } from "vitest";

import { channelWorkerHealthView } from "@/lib/shared/channels-health";

const NOW = Date.parse("2024-01-01T00:01:00.000Z");

describe("channel worker health view", () => {
  it("counts a worker whose last poll is fresh as alive", () => {
    const view = channelWorkerHealthView(
      { lastPollAt: "2024-01-01T00:00:45.000Z", lastFailureAt: null, consecutiveFailures: 0, nextRetryAt: null },
      NOW,
    );

    expect(view).toEqual({
      alive: true,
      backingOff: false,
      consecutiveFailures: 0,
      lastPollAt: "2024-01-01T00:00:45.000Z",
      retryInMs: null,
    });
  });

  it("treats a poll older than the freshness window as not alive", () => {
    const view = channelWorkerHealthView(
      { lastPollAt: "2024-01-01T00:00:00.000Z", lastFailureAt: null, consecutiveFailures: 1, nextRetryAt: null },
      NOW,
    );

    expect(view.alive).toBe(false);
  });

  it("reports the backoff still to wait", () => {
    const view = channelWorkerHealthView(
      {
        lastPollAt: null,
        lastFailureAt: "2024-01-01T00:00:50.000Z",
        consecutiveFailures: 3,
        nextRetryAt: "2024-01-01T00:01:20.000Z",
      },
      NOW,
    );

    expect(view.backingOff).toBe(true);
    expect(view.retryInMs).toBe(20_000);
  });

  it("reports a channel that never polled as idle with no backoff", () => {
    expect(channelWorkerHealthView(null, NOW)).toEqual({
      alive: false,
      backingOff: false,
      consecutiveFailures: 0,
      lastPollAt: null,
      retryInMs: null,
    });
  });
});
