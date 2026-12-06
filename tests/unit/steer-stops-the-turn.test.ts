import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { isSteerAbort } from "@/lib/server/steer-abort";
import { createFakeAgentSession } from "./support/fake-agent-session";

function wrapperWithSession() {
  const fake = createFakeAgentSession();
  return { fake, wrapper: new AgentSessionWrapper(fake.inner, "user", null) };
}

function wrapperObservingAbortMarks() {
  const fake = createFakeAgentSession();
  const marks: boolean[] = [];
  const inner = new Proxy(fake.inner, {
    get(target, prop, receiver) {
      if (prop === "abort") {
        return async () => {
          marks.push(isSteerAbort(target.sessionId));
          return target.abort();
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return { fake, marks, wrapper: new AgentSessionWrapper(inner, "user", null) };
}

describe("steering during a running turn", () => {
  it("stops the turn and starts a new one with the steering message", async () => {
    const { fake, wrapper } = wrapperWithSession();
    fake.beginTurn();

    await expect(wrapper.send({ type: "steer", message: "stop, do this instead" })).resolves.toBeNull();

    expect(fake.actions()).toEqual(["abort", "prompt:stop, do this instead"]);
  });

  it("marks the abort as a steer while the running turn stops", async () => {
    const { fake, marks, wrapper } = wrapperObservingAbortMarks();
    fake.beginTurn();

    await wrapper.send({ type: "steer", message: "stop, do this instead" });

    expect(marks).toEqual([true]);
    expect(isSteerAbort("session-1")).toBe(false);
  });

  it("does not mark an explicit stop as a steer", async () => {
    const { fake, marks, wrapper } = wrapperObservingAbortMarks();
    fake.beginTurn();

    await wrapper.send({ type: "abort" });

    expect(marks).toEqual([false]);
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
    });

    await wrapper.send({ type: "steer", message: "never mind" });

    await expect(gate).resolves.toMatchObject({ decision: "deny" });
    expect(wrapper.snapshotPendingGates()).toEqual([]);
  });
});
