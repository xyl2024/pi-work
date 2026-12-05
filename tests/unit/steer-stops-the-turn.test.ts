import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createFakeAgentSession } from "./support/fake-agent-session";

function wrapperWithSession() {
  const fake = createFakeAgentSession();
  return { fake, wrapper: new AgentSessionWrapper(fake.inner, "user", null) };
}

describe("steering during a running turn", () => {
  it("stops the turn and starts a new one with the steering message", async () => {
    const { fake, wrapper } = wrapperWithSession();
    fake.beginTurn();

    await expect(wrapper.send({ type: "steer", message: "stop, do this instead" })).resolves.toBeNull();

    expect(fake.actions()).toEqual(["abort", "prompt:stop, do this instead"]);
  });

  it("queues the steering message when no turn is running", async () => {
    const { fake, wrapper } = wrapperWithSession();

    await wrapper.send({ type: "steer", message: "this way" });

    expect(fake.actions()).toEqual(["steer:this way"]);
  });

  it("denies a pending permission request so the stopped turn settles", async () => {
    const { fake, wrapper } = wrapperWithSession();
    fake.beginTurn();
    const gate = wrapper.gates.runPermissionGate({
      toolCallId: "call-1",
      kind: "escalation",
      command: "make -C /opt/toolchain",
      targetMode: "full-access",
      justification: "the toolchain lives outside the project",
      timeoutMs: null,
    });

    await wrapper.send({ type: "steer", message: "never mind" });

    await expect(gate).resolves.toMatchObject({ decision: "deny" });
    expect(wrapper.snapshotPendingGates()).toEqual([]);
  });
});
