import { describe, expect, it } from "vitest";
import type { ContextUsage } from "@/lib/shared/session-runtime-state";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";

export interface SessionRuntimeProbe {
  runtime: SessionRuntime;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
}

export type SessionRuntimeContractFactory = () => SessionRuntimeProbe;

const USAGE_A: ContextUsage = { percent: 10, contextWindow: 1000, tokens: 100 };
const USAGE_B: ContextUsage = { percent: 20, contextWindow: 1000, tokens: 200 };

function agentStart(): SessionEvent {
  return { type: "agent_start" };
}

function agentSettled(): SessionEvent {
  return { type: "agent_settled" };
}

export function runSessionRuntimeContractTests(
  name: string,
  factory: SessionRuntimeContractFactory,
): void {
  describe(`${name} session runtime contract`, () => {
    it("reports itself alive until it is destroyed", () => {
      const { runtime } = factory();
      expect(runtime.isAlive()).toBe(true);
      runtime.destroy();
      expect(runtime.isAlive()).toBe(false);
    });

    it("destroys idempotently and notifies destroy listeners once", () => {
      const { runtime } = factory();
      let destroyed = 0;
      const off = runtime.onDestroy(() => {
        destroyed += 1;
      });
      runtime.destroy();
      runtime.destroy();
      expect(destroyed).toBe(1);
      off();
      runtime.destroy();
      expect(destroyed).toBe(1);
    });

    it("stops notifying destroy listeners that unsubscribed", () => {
      const { runtime } = factory();
      let destroyed = 0;
      const off = runtime.onDestroy(() => {
        destroyed += 1;
      });
      off();
      runtime.destroy();
      expect(destroyed).toBe(0);
    });

    it("delivers events to every subscriber and stops after unsubscribe", () => {
      const { runtime, push } = factory();
      const first: SessionEvent[] = [];
      const second: SessionEvent[] = [];
      const off = runtime.onEvent((event) => first.push(event));
      runtime.onEvent((event) => second.push(event));
      push(agentStart());
      off();
      push(agentSettled());
      expect(first).toEqual([agentStart()]);
      expect(second).toEqual([agentStart(), agentSettled()]);
    });

    it("keeps delivering events when one subscriber throws", () => {
      const { runtime, push } = factory();
      const received: SessionEvent[] = [];
      runtime.onEvent(() => {
        throw new Error("subscriber failed");
      });
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering events after destroy", () => {
      const { runtime, push } = factory();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      runtime.destroy();
      push(agentSettled());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering its own emissions after destroy", () => {
      const { runtime } = factory();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 1 });
      runtime.destroy();
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 2 });
      expect(received).toEqual([
        { type: "suggested_prompt", leafId: "leaf-1", suggestion: "try this", generatedAt: 1 },
      ]);
    });

    it("reflects the running state of arrived events", () => {
      const { runtime, push } = factory();
      expect(runtime.isRunning()).toBe(false);
      push(agentStart());
      expect(runtime.isRunning()).toBe(true);
      push(agentSettled());
      expect(runtime.isRunning()).toBe(false);
    });

    it("answers the context usage from local state refreshed by events", () => {
      const probe = factory();
      probe.setContextUsage(USAGE_A);
      probe.push(agentStart());
      expect(probe.runtime.getContextUsage()).toEqual(USAGE_A);
      probe.setContextUsage(USAGE_B);
      expect(probe.runtime.getContextUsage()).toEqual(USAGE_A);
      probe.push(agentSettled());
      expect(probe.runtime.getContextUsage()).toEqual(USAGE_B);
    });

    it("rejects unknown commands", async () => {
      const { runtime } = factory();
      await expect(runtime.send({ type: "not_a_command" })).rejects.toThrow(
        "Unsupported command: not_a_command",
      );
    });

    it("returns the command result unchanged", async () => {
      const { runtime } = factory();
      expect(await runtime.send({ type: "abort" })).toBeNull();
    });

    it("answers the session state after a state query", async () => {
      const { runtime } = factory();
      const state = (await runtime.send({ type: "get_state" })) as {
        sessionId: string;
        isRunning: boolean;
      };
      expect(state.sessionId).toBe(runtime.sessionId);
      expect(state.isRunning).toBe(false);
    });

    it("reports the tool selection it was given", () => {
      const { runtime } = factory();
      runtime.setToolSelection(["bash"]);
      expect(runtime.toolSelection).toEqual(["bash"]);
      runtime.setToolSelection("all");
      expect(runtime.toolSelection).toBe("all");
    });

    it("has no pending gates when nothing is waiting for the user", () => {
      const { runtime } = factory();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });

    it("reports no pending gates after destroy", () => {
      const { runtime } = factory();
      runtime.destroy();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });
  });
}
