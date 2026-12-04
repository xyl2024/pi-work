import { describe, expect, it } from "vitest";
import type { ContextUsage } from "@/lib/shared/session-runtime-state";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";

export interface SessionRuntimeProbe {
  runtime: SessionRuntime;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
}

export type SessionRuntimeContractFactory = () => SessionRuntimeProbe | Promise<SessionRuntimeProbe>;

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
  const take = async (): Promise<SessionRuntimeProbe> => await factory();

  describe(`${name} session runtime contract`, () => {
    it("reports itself alive until it is destroyed", async () => {
      const { runtime } = await take();
      expect(runtime.isAlive()).toBe(true);
      runtime.destroy();
      expect(runtime.isAlive()).toBe(false);
    });

    it("destroys idempotently and notifies destroy listeners once", async () => {
      const { runtime } = await take();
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

    it("stops notifying destroy listeners that unsubscribed", async () => {
      const { runtime } = await take();
      let destroyed = 0;
      const off = runtime.onDestroy(() => {
        destroyed += 1;
      });
      off();
      runtime.destroy();
      expect(destroyed).toBe(0);
    });

    it("delivers events to every subscriber and stops after unsubscribe", async () => {
      const { runtime, push } = await take();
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

    it("keeps delivering events when one subscriber throws", async () => {
      const { runtime, push } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent(() => {
        throw new Error("subscriber failed");
      });
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering events after destroy", async () => {
      const { runtime, push } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      runtime.destroy();
      push(agentSettled());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering its own emissions after destroy", async () => {
      const { runtime } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 1 });
      runtime.destroy();
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 2 });
      expect(received).toEqual([
        { type: "suggested_prompt", leafId: "leaf-1", suggestion: "try this", generatedAt: 1 },
      ]);
    });

    it("reflects the running state of arrived events", async () => {
      const { runtime, push } = await take();
      expect(runtime.isRunning()).toBe(false);
      push(agentStart());
      expect(runtime.isRunning()).toBe(true);
      push(agentSettled());
      expect(runtime.isRunning()).toBe(false);
    });

    it("answers the context usage from local state refreshed by events", async () => {
      const probed = await take();
      probed.setContextUsage(USAGE_A);
      probed.push(agentStart());
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_A);
      probed.setContextUsage(USAGE_B);
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_A);
      probed.push(agentSettled());
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_B);
    });

    it("rejects unknown commands", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "not_a_command" })).rejects.toThrow(
        "Unsupported command: not_a_command",
      );
    });

    it("returns the command result unchanged", async () => {
      const { runtime } = await take();
      expect(await runtime.send({ type: "get_tools" })).toEqual([
        { name: "bash", description: "run a command", active: true, exposure: "model-only", parameters: {} },
        { name: "read", description: "read a file", active: true, exposure: "model-only", parameters: {} },
      ]);
    });

    it("answers the session state after a state query", async () => {
      const { runtime } = await take();
      const state = (await runtime.send({ type: "get_state" })) as {
        sessionId: string;
        isRunning: boolean;
      };
      expect(state.sessionId).toBe(runtime.sessionId);
      expect(state.isRunning).toBe(false);
    });

    it("reports the tool selection it was given", async () => {
      const { runtime } = await take();
      runtime.setToolSelection(["bash"]);
      expect(runtime.toolSelection).toEqual(["bash"]);
      runtime.setToolSelection("all");
      expect(runtime.toolSelection).toBe("all");
    });

    it("has no pending gates when nothing is waiting for the user", async () => {
      const { runtime } = await take();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });

    it("reports no pending gates after destroy", async () => {
      const { runtime } = await take();
      runtime.destroy();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });
  });
}
