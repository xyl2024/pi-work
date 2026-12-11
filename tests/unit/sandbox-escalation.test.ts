import { describe, expect, it } from "vitest";
import {
  NO_BASE_MODE_REASON,
  REQUESTABLE_SANDBOX_MODES,
  planEscalation,
  resolveCallSandbox,
  sessionSwitchNotice,
  type EscalationAsk,
  type EscalationAsker,
} from "@/lib/server/sandbox/escalation";
import {
  sandboxDenialMarker,
  sandboxEscalationParameterErrorText,
  sandboxEscalationRefusedText,
} from "@/lib/shared/sandbox-denial";

const WIDER = { sandbox_permissions: "full-access", justification: "the toolchain lives outside the project" };

describe("what a call is asking for", () => {
  it("asks nobody when the call carries no escalation parameters", () => {
    expect(planEscalation({ command: "ls" }, "workspace-write")).toEqual({ kind: "none" });
  });

  it("treats literal null placeholders as parameters that were not passed", () => {
    expect(planEscalation({ sandbox_permissions: "null", justification: "null" }, "workspace-write")).toEqual({
      kind: "none",
    });
    expect(planEscalation({ sandbox_permissions: null, justification: " null " }, "workspace-write")).toEqual({
      kind: "none",
    });
    expect(planEscalation({ sandbox_permissions: "use_null", justification: null }, "workspace-write")).toEqual({
      kind: "none",
    });
  });

  it("asks for nothing when only a justification arrives, because no target mode was named", () => {
    expect(
      planEscalation({ sandbox_permissions: "undefined", justification: "needs /etc" }, "workspace-write"),
    ).toEqual({
      kind: "none",
    });
    expect(planEscalation({ justification: "reach a toolchain outside" }, "workspace-write")).toEqual({ kind: "none" });
  });

  it("reads the permission-mode names other harnesses use for the same two targets", () => {
    expect(
      planEscalation({ sandbox_permissions: "acceptEdits", justification: "edit in the project" }, "read-only"),
    ).toEqual({
      kind: "ask",
      mode: "workspace-write",
      justification: "edit in the project",
    });
    for (const target of ["require_escalated", "bypassPermissions", "danger-full-access", "full_access"]) {
      expect(
        planEscalation({ sandbox_permissions: target, justification: "reach the toolchain" }, "workspace-write"),
      ).toEqual({
        kind: "ask",
        mode: "full-access",
        justification: "reach the toolchain",
      });
    }
  });

  it("asks for the wider mode when the target outranks the session's mode", () => {
    expect(planEscalation(WIDER, "workspace-write")).toEqual({
      kind: "ask",
      mode: "full-access",
      justification: "the toolchain lives outside the project",
    });
    expect(
      planEscalation({ sandbox_permissions: "workspace-write", justification: "needs a repo" }, "read-only"),
    ).toMatchObject({
      kind: "ask",
      mode: "workspace-write",
    });
  });

  it("grants the session's own mode without asking when the target is the same", () => {
    expect(
      planEscalation({ sandbox_permissions: "workspace-write", justification: "  " }, "workspace-write"),
    ).toMatchObject({
      kind: "invalid",
    });
    expect(
      planEscalation(
        { sandbox_permissions: "workspace-write", justification: "rewrite a file in the project" },
        "workspace-write",
      ),
    ).toEqual({ kind: "settled", mode: "workspace-write" });
  });

  it("keeps the wider session mode when the call asks for a weaker one", () => {
    expect(
      planEscalation(
        { sandbox_permissions: "workspace-write", justification: "one file in the project" },
        "full-access",
      ),
    ).toEqual({ kind: "settled", mode: "full-access" });
  });

  it("rejects a target outside the requestable set", () => {
    for (const target of ["read-only", "yolo", "", 42, { mode: "full-access" }]) {
      const plan = planEscalation({ sandbox_permissions: target, justification: "why not" }, "workspace-write");
      expect(plan.kind).toBe("invalid");
    }
    expect(REQUESTABLE_SANDBOX_MODES).toEqual(["workspace-write", "full-access"]);
  });

  it("rejects a target that arrives without its justification", () => {
    const plan = planEscalation({ sandbox_permissions: "full-access" }, "workspace-write");

    expect(plan).toEqual({ kind: "invalid", reason: expect.stringContaining("needs a justification") });
  });

  it("rejects an empty or non-text justification", () => {
    for (const justification of ["", "   ", 7, null]) {
      expect(planEscalation({ sandbox_permissions: "full-access", justification }, "workspace-write").kind).toBe(
        "invalid",
      );
    }
  });
});

function askerOf(verdict: { decision: "allow"; scope?: "once" | "session" } | { decision: "deny"; reason: string }) {
  const seen: EscalationAsk[] = [];
  const ask: EscalationAsker = async (request) => {
    seen.push(request);
    return verdict.decision === "allow" ? { decision: "allow", scope: verdict.scope ?? "once" } : verdict;
  };
  return { ask, seen };
}

const callOf = (over: Partial<Parameters<typeof resolveCallSandbox>[0]> = {}) => ({
  params: WIDER,
  toolCallId: "call-1",
  subject: "make -C /opt/toolchain",
  baseMode: "workspace-write" as const,
  ask: null,
  ...over,
});

describe("turning an escalation into the mode this call runs under", () => {
  it("runs the call at the wider mode once the user allows it", async () => {
    const { ask, seen } = askerOf({ decision: "allow" });

    await expect(resolveCallSandbox(callOf({ ask }))).resolves.toEqual({
      kind: "widened",
      mode: "full-access",
      scope: "once",
    });
    expect(seen).toEqual([
      {
        toolCallId: "call-1",
        subject: "make -C /opt/toolchain",
        currentMode: "workspace-write",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      },
    ]);
  });

  it("marks the call as the one that switched the whole session", async () => {
    const { ask } = askerOf({ decision: "allow", scope: "session" });

    await expect(resolveCallSandbox(callOf({ ask }))).resolves.toEqual({
      kind: "widened",
      mode: "full-access",
      scope: "session",
    });
  });

  it("refuses the call in the session's own mode when the user rejects it", async () => {
    const { ask } = askerOf({ decision: "deny", reason: "Denied by user: the escalation to full-access mode" });

    const outcome = await resolveCallSandbox(callOf({ ask }));

    expect(outcome.kind).toBe("refused");
    expect(outcome).toMatchObject({ mode: "workspace-write" });
    expect(outcome.kind === "refused" && outcome.text.startsWith(sandboxDenialMarker("workspace-write"))).toBe(true);
    expect(outcome.kind === "refused" && outcome.text).toContain("Denied by user");
  });

  it("refuses with the reason the gate gave for a cancel or an empty room", async () => {
    for (const reason of [
      "Denied: nobody could approve this request.",
      "Denied: the approval request was cancelled before anyone answered.",
    ]) {
      const { ask } = askerOf({ decision: "deny", reason });
      const outcome = await resolveCallSandbox(callOf({ ask }));

      expect(outcome).toMatchObject({ kind: "refused", mode: "workspace-write" });
      expect(outcome.kind === "refused" && outcome.text).toContain(reason);
    }
  });

  it("refuses instead of hanging when nobody can be asked", async () => {
    const outcome = await resolveCallSandbox(callOf({ ask: null }));

    expect(outcome).toMatchObject({ kind: "refused", mode: "workspace-write" });
    expect(outcome.kind === "refused" && outcome.text).toContain("nobody could approve");
  });

  it("refuses when the approver itself fails", async () => {
    const ask: EscalationAsker = async () => {
      throw new Error("channel down");
    };

    const outcome = await resolveCallSandbox(callOf({ ask }));

    expect(outcome).toMatchObject({ kind: "refused", mode: "workspace-write" });
    expect(outcome.kind === "refused" && outcome.text).toContain("channel down");
  });

  it("reports a parameter error without asking anybody", async () => {
    const { ask, seen } = askerOf({ decision: "allow" });

    const outcome = await resolveCallSandbox(
      callOf({ ask, params: { sandbox_permissions: "root-all", justification: "please" } }),
    );

    expect(outcome.kind).toBe("invalid");
    expect(outcome.kind === "invalid" && outcome.text).toBe(
      sandboxEscalationParameterErrorText("sandbox_permissions must be one of workspace-write, full-access"),
    );
    expect(seen).toEqual([]);
  });

  it("keeps the session's mode when the call asks for nothing or for no more", async () => {
    const { ask, seen } = askerOf({ decision: "allow" });

    await expect(resolveCallSandbox(callOf({ ask, params: { command: "ls" } }))).resolves.toEqual({
      kind: "session-mode",
    });
    await expect(
      resolveCallSandbox(
        callOf({
          ask,
          baseMode: "full-access",
          params: { sandbox_permissions: "workspace-write", justification: "one file" },
        }),
      ),
    ).resolves.toEqual({ kind: "session-mode" });
    expect(seen).toEqual([]);
  });

  it("has nothing to escalate when no sandbox policy is in force and the call asks for nothing", async () => {
    const { ask, seen } = askerOf({ decision: "allow" });

    await expect(resolveCallSandbox(callOf({ ask, baseMode: null, params: { command: "ls" } }))).resolves.toEqual({
      kind: "session-mode",
    });
    expect(seen).toEqual([]);
  });

  it("reports a parameter error instead of dropping escalation parameters nobody can judge", async () => {
    const { ask, seen } = askerOf({ decision: "allow" });

    for (const params of [WIDER, { sandbox_permissions: "full-access" }]) {
      const outcome = await resolveCallSandbox(callOf({ ask, baseMode: null, params }));

      expect(outcome).toEqual({
        kind: "invalid",
        text: sandboxEscalationParameterErrorText(NO_BASE_MODE_REASON),
      });
    }
    expect(seen).toEqual([]);

    await expect(
      resolveCallSandbox(callOf({ ask, baseMode: null, params: { justification: "why not" } })),
    ).resolves.toEqual({ kind: "session-mode" });
    expect(seen).toEqual([]);
  });
});

describe("the refusal text both tool families share", () => {
  it("carries the usual denial marker and says the escalation was refused, not the command", () => {
    const text = sandboxEscalationRefusedText("workspace-write", "Denied by user");

    expect(text.startsWith(sandboxDenialMarker("workspace-write"))).toBe(true);
    expect(text).toContain("Denied by user");
    expect(text).toContain("did not run");
    expect(text).not.toContain("retry once with the narrowest wider");
  });

  it("names the parameter that is wrong", () => {
    expect(sandboxEscalationParameterErrorText("justification must be a non-empty reason")).toContain(
      "justification must be a non-empty reason",
    );
  });
});

describe("the note a widened call carries", () => {
  it("tells the model the whole session moved when the approval covered it", () => {
    const note = sessionSwitchNotice({ kind: "widened", mode: "full-access", scope: "session" });

    expect(note).toContain("this session is now full-access");
    expect(note).toContain("do not ask again");
  });

  it("says nothing for a call that only widened itself, or for one that ran as the session does", () => {
    expect(sessionSwitchNotice({ kind: "widened", mode: "full-access", scope: "once" })).toBeNull();
    expect(sessionSwitchNotice({ kind: "session-mode" })).toBeNull();
  });
});
