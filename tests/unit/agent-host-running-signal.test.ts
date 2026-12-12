import { describe, expect, it, vi } from "vitest";
import { adoptHostedRuntime } from "@/lib/server/agent-host/recovery";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { getRegistry } from "@/lib/server/session-registry";
import { onStatusChange } from "@/lib/server/status-stream/events";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const SESSION_ID = "session-1";

function openProxy() {
  const pair = createMemoryLinkPair();
  const runtime = createAgentHostRuntime({
    link: pair.mother,
    request: { sessionId: SESSION_ID, sessionFile: null, cwd: "/tmp/pi-work-running-signal" },
  });
  return { pair, runtime };
}

function pushTurnState(
  pair: ReturnType<typeof openProxy>["pair"],
  isRunning: boolean,
  type: "agent_start" | "agent_settled",
): void {
  pair.host.send({
    type: "event",
    sessionId: SESSION_ID,
    event: { type },
    state: { isRunning, isCompacting: false, pendingGates: [] },
  });
}

describe("a hosted session's running state reaches the mother's session topic", () => {
  it("signals the session topic when a turn starts", () => {
    const { pair, runtime } = openProxy();
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    pushTurnState(pair, true, "agent_start");

    expect(runtime.isRunning()).toBe(true);
    expect(onChange).toHaveBeenCalled();

    stop();
    pair.close();
  });

  it("signals the session topic when a turn settles", () => {
    const { pair, runtime } = openProxy();
    pushTurnState(pair, true, "agent_start");
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    pushTurnState(pair, false, "agent_settled");

    expect(runtime.isRunning()).toBe(false);
    expect(onChange).toHaveBeenCalled();

    stop();
    pair.close();
  });

  it("stays quiet when a frame does not move the running state", () => {
    const { pair } = openProxy();
    pushTurnState(pair, true, "agent_start");
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    pushTurnState(pair, true, "agent_start");

    expect(onChange).not.toHaveBeenCalled();

    stop();
    pair.close();
  });

  it("signals the session topic when the mother starts tracking a hosted session", () => {
    const { pair, runtime } = openProxy();
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    adoptHostedRuntime(SESSION_ID, runtime);

    expect(onChange).toHaveBeenCalled();

    stop();
    pair.close();
    getRegistry().clear();
  });

  it("signals the session topic when the mother drops a hosted session", () => {
    const { pair, runtime } = openProxy();
    adoptHostedRuntime(SESSION_ID, runtime);
    pushTurnState(pair, true, "agent_start");
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    pair.close();

    expect(runtime.isRunning()).toBe(false);
    expect(onChange).toHaveBeenCalled();

    stop();
    getRegistry().clear();
  });
});
