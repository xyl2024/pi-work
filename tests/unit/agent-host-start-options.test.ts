import { describe, expect, it } from "vitest";

import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import type { AgentHostOpenSessionRequest } from "@/lib/shared/agent-host-protocol";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

function startedSession(options: AgentHostOpenSessionRequest["options"]) {
  const pair = createMemoryLinkPair();
  const runtime = createAgentHostRuntime({
    request: {
      sessionId: "legacy-start",
      sessionFile: null,
      cwd: "/work",
      source: "scheduled",
      ...(options ? { options } : {}),
    },
    link: pair.mother,
  });
  return { runtime, policy: runtime.sandboxPolicy };
}

describe("startup options become the session's sandbox policy", () => {
  it.each([
    ["confirm", { mode: "workspace-write", approval: "ask" }],
    ["full_access", { mode: "full-access", approval: "never" }],
    ["auto_deny", { mode: "workspace-write", approval: "ask" }],
  ] as const satisfies ReadonlyArray<readonly [string, SandboxPolicy]>)(
    "reads the legacy %s value as %o",
    (legacy, expected) => {
      const { runtime, policy } = startedSession({ permissionMode: legacy });

      expect(policy).toEqual(expected);
      runtime.destroy();
    },
  );

  it("takes the two-field shape as it is, without mapping it", () => {
    const { runtime, policy } = startedSession({ sandboxPolicy: { mode: "read-only", approval: "never" } });

    expect(policy).toEqual({ mode: "read-only", approval: "never" });
    runtime.destroy();
  });

  it("falls back to the default policy when no mode is supplied", () => {
    const { runtime, policy } = startedSession(undefined);

    expect(policy).toEqual({ mode: "workspace-write", approval: "ask" });
    runtime.destroy();
  });
});
