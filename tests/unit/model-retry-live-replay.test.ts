import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import type { SessionEvent } from "@/lib/shared/session-events";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const RETRY = {
  type: "auto_retry_start" as const,
  attempt: 1,
  maxAttempts: 3,
  delayMs: 4_000,
  errorMessage: "rate limited",
  entryId: "retry-entry-1",
  ts: 1_700_000_000_000,
};

function startedWrapper() {
  const fake = createFakeAgentSession({ sessionId: "retry-session" });
  const wrapper = new AgentSessionWrapper(fake.inner, "user", null);
  const received: SessionEvent[] = [];
  wrapper.onEvent((event) => received.push(event));
  wrapper.start();
  return { fake, wrapper, received };
}

describe("a scheduled model retry stays available for a reconnecting event stream", () => {
  it("keeps the retry entry id and start timestamp and clears it once the retry ends", () => {
    const { fake, wrapper, received } = startedWrapper();

    fake.push({ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 4_000, errorMessage: "rate limited" });

    const pending = wrapper.snapshotPendingModelRetry?.();
    expect(pending).toMatchObject({
      type: "auto_retry_start",
      attempt: 1,
      maxAttempts: 3,
      delayMs: 4_000,
      errorMessage: "rate limited",
      entryId: "custom-entry-1",
    });
    expect(typeof (pending as { ts?: number }).ts).toBe("number");
    expect(received).toEqual([pending]);

    fake.push({ type: "auto_retry_end", success: true, attempt: 1 });
    expect(wrapper.snapshotPendingModelRetry?.()).toBeNull();
    wrapper.destroy();
  });

  it("drops the pending retry when the turn settles without an end event", () => {
    const { fake, wrapper } = startedWrapper();

    fake.push({ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 1_000, errorMessage: "boom" });
    expect(wrapper.snapshotPendingModelRetry?.()).not.toBeNull();

    fake.push({ type: "agent_settled" });
    expect(wrapper.snapshotPendingModelRetry?.()).toBeNull();
    wrapper.destroy();
  });

  it("reports the retry scheduled by a hosted session", () => {
    const pair = createMemoryLinkPair();
    const runtime = createAgentHostRuntime({
      link: pair.mother,
      request: { sessionId: "session-1", sessionFile: null, cwd: "/tmp/pi-work-retry-replay" },
    });

    pair.host.send({
      type: "event",
      sessionId: "session-1",
      event: RETRY,
      state: { isRunning: true, isCompacting: false },
    });

    expect(runtime.snapshotPendingModelRetry?.()).toEqual(RETRY);

    pair.host.send({
      type: "event",
      sessionId: "session-1",
      event: { type: "auto_retry_end", success: false, attempt: 1 },
      state: { isRunning: false, isCompacting: false },
    });
    expect(runtime.snapshotPendingModelRetry?.()).toBeNull();
    pair.close();
  });
});
