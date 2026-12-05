import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunTurnSpec } from "@/lib/server/turn";

const mocks = vi.hoisted(() => ({
  runTurn: vi.fn(),
  startSessionRuntime: vi.fn(),
  getRpcSession: vi.fn(),
}));

vi.mock("@/lib/server/turn/orchestrate", () => ({
  runTurn: mocks.runTurn,
}));

vi.mock("@/lib/server/rpc-manager", () => ({
  getRpcSession: mocks.getRpcSession,
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: mocks.startSessionRuntime,
}));

import { runTurnRpcSession } from "@/lib/server/turn/rpc-factory";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.startSessionRuntime.mockResolvedValue({
    runtime: { sessionId: "real-1" },
    realSessionId: "real-1",
  });
  mocks.runTurn.mockImplementation(
    async (
      spec: RunTurnSpec,
      factory: (
        cwd: string,
        toolNames: RunTurnSpec["toolNames"],
        source: string,
        policy: { kind: "fresh" },
        permissionMode?: RunTurnSpec["permissionMode"],
      ) => Promise<{ sessionId: string; realSessionId: string }>,
    ) => {
      const acquired = await factory(
        spec.cwd,
        spec.toolNames,
        spec.source ?? "user",
        { kind: "fresh" },
        spec.permissionMode,
      );
      return {
        status: "completed",
        text: "done",
        hasReply: true,
        error: null,
        stopReason: "end_turn",
        sessionId: acquired.sessionId,
        realSessionId: acquired.realSessionId,
      };
    },
  );
});

describe("turn session start options", () => {
  it.each(["auto_deny", "full_access"] as const)(
    "forwards the %s mode to the session runtime start",
    async (permissionMode) => {
      await runTurnRpcSession({
        cwd: "/tmp/project",
        prompt: "go",
        source: "scheduled",
        permissionMode,
        timeoutMs: 1000,
      });

      expect(mocks.startSessionRuntime).toHaveBeenCalledTimes(1);
      const args = mocks.startSessionRuntime.mock.calls[0][0];
      expect(args.cwd).toBe("/tmp/project");
      expect(args.source).toBe("scheduled");
      expect(args.options).toEqual({ permissionMode });
    },
  );

  it("leaves start options untouched when no mode is supplied", async () => {
    await runTurnRpcSession({
      cwd: "/tmp/project",
      prompt: "go",
      source: "scheduled",
      timeoutMs: 1000,
    });

    expect(mocks.startSessionRuntime.mock.calls[0][0].options).toBeUndefined();
  });
});
