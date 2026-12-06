import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InteractionGates,
  type GateAuditEntry,
  type PermissionGateRequest,
} from "@/lib/server/interaction-gates";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SandboxMode, SandboxPolicy } from "@/lib/shared/sandbox-policy";

const ASK: SandboxPolicy = { mode: "workspace-write", approval: "ask" };
const NEVER_ASK: SandboxPolicy = { mode: "workspace-write", approval: "never" };

function makeGates(
  session: {
    policy?: SandboxPolicy;
    unattended?: boolean;
    grantSessionMode?: (mode: SandboxMode) => boolean;
  } = {},
) {
  const emitted: SessionEvent[] = [];
  const audit: GateAuditEntry[] = [];
  const gates = new InteractionGates({
    emit: (event) => emitted.push(event),
    audit: (entry) => audit.push(entry),
    sandboxPolicy: () => session.policy ?? ASK,
    unattended: () => session.unattended === true,
    grantSessionMode: session.grantSessionMode ?? (() => true),
  });
  return { gates, emitted, audit };
}

const bashGate = (over: Partial<PermissionGateRequest> = {}): PermissionGateRequest => ({
  toolCallId: "call-1",
  kind: "escalation",
  command: "make -C /opt/toolchain",
  targetMode: "full-access",
  justification: "the toolchain lives outside the project",
  deniedSubject: "the escalation to full-access mode",
  ...over,
});

describe("opening and deciding a gate", () => {
  it("emits the wire event and hands an approval back to the waiter", async () => {
    const { gates, emitted } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    expect(emitted).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-1",
        command: "make -C /opt/toolchain",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      },
    ]);

    expect(gates.resolvePermission("call-1", "allowed_once")).toBe(true);
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("returns false for a gate that does not exist instead of throwing", () => {
    const { gates } = makeGates();
    expect(gates.resolvePermission("never-opened", "allowed_once")).toBe(false);
  });
});

describe("an approval that covers the whole session", () => {
  it("lets the waiting call through and records the answer the person gave", async () => {
    const { gates, audit } = makeGates();
    const pending = gates.runPermissionGate(escalationGate());

    expect(gates.resolvePermission("call-esc", "allowed_session")).toBe(true);
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "session" });
    expect(audit.at(-1)).toMatchObject({ phase: "decided", decision: "allowed_session" });
  });

  it("lets the call through without claiming the session moved when the mode cannot be recorded", async () => {
    const { gates } = makeGates({ grantSessionMode: () => false });
    const pending = gates.runPermissionGate(escalationGate());

    gates.resolvePermission("call-esc", "allowed_session");

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("still lets the call through when recording the mode throws", async () => {
    const { gates } = makeGates({
      grantSessionMode: () => {
        throw new Error("session policy store is down");
      },
    });
    const pending = gates.runPermissionGate(escalationGate());

    gates.resolvePermission("call-esc", "allowed_session");

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });
});

describe("a rejection is the only other way out", () => {
  it("turns the user's rejection into a reason", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate({ deniedSubject: undefined }));

    gates.resolvePermission("call-1", "rejected");
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });

  it("names what was denied when the call site says so", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(
      bashGate({ deniedSubject: "the escalation to read-only mode" }),
    );

    gates.resolvePermission("call-1", "rejected");
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user: the escalation to read-only mode",
    });
  });

  it("treats a cancellation as a denial", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    gates.resolvePermission("call-1", "cancelled");
    const outcome = await pending;
    expect(outcome.decision).toBe("deny");
    expect(outcome.decision === "deny" && outcome.reason).toContain("cancelled");
  });

  it("treats an unavailable approver as a denial", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    gates.resolvePermission("call-1", "unavailable");
    const outcome = await pending;
    expect(outcome.decision).toBe("deny");
    expect(outcome.decision === "deny" && outcome.reason).toContain("approve");
  });
});

describe("the decision payload is a closed set", () => {
  const illegal: unknown[] = [
    "allow_once",
    "allow_similar",
    "deny",
    "",
    "ALLOWED_ONCE",
    42,
    null,
    undefined,
    { decision: "allowed_once" },
  ];

  for (const payload of illegal) {
    it(`settles ${JSON.stringify(payload) ?? String(payload)} as unavailable`, async () => {
      const { gates } = makeGates();
      const pending = gates.runPermissionGate(bashGate());

      expect(gates.resolvePermission("call-1", payload)).toBe(true);
      const outcome = await pending;
      expect(outcome.decision).toBe("deny");
      expect(outcome.decision === "deny" && outcome.reason).not.toBe("Denied by user");
      expect(gates.snapshot()).toEqual([]);
    });
  }

  it("never lets an unknown payload outrank a later legal decision", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    gates.resolvePermission("call-1", "yolo");
    expect(gates.resolvePermission("call-1", "allowed_once")).toBe(false);
    await expect(pending).resolves.toMatchObject({ decision: "deny" });
  });
});

describe("when nobody can answer", () => {
  it("refuses an unattended session outright, naming the missing approver and opening no gate", async () => {
    const { gates, emitted, audit } = makeGates({ unattended: true });
    const outcome = await gates.runPermissionGate(bashGate());

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("the escalation to full-access mode");
    expect(reason).toContain("nobody can approve");
    expect(reason).not.toContain("Denied by user");
    expect(emitted).toEqual([]);
    expect(gates.snapshot()).toEqual([]);
    expect(gates.resolvePermission("call-1", "allowed_once")).toBe(false);
    expect(audit.map((entry) => entry.phase)).toEqual(["asked", "decided"]);
    expect(audit[1]).toMatchObject({ decision: "unavailable", requestId: "call-1" });
  });

  it("refuses an unattended escalation and still names the mode that was asked for", async () => {
    const { gates, emitted } = makeGates({ unattended: true });

    const outcome = await gates.runPermissionGate(escalationGate());

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("full-access");
    expect(reason).toContain("escalation");
    expect(reason).toContain("nobody can approve");
    expect(emitted).toEqual([]);
  });

  it("never asks at all in a session whose approval policy is never", async () => {
    const { gates, emitted, audit } = makeGates({ policy: NEVER_ASK });

    const outcome = await gates.runPermissionGate(escalationGate());

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("full-access");
    expect(reason).toContain("never asks");
    expect(emitted).toEqual([]);
    expect(audit).toEqual([]);
    expect(gates.snapshot()).toEqual([]);
  });

  it("opens the ordinary gate when the session asks and somebody is there", async () => {
    const confirm = makeGates();
    const pending = confirm.gates.runPermissionGate(bashGate());

    expect(confirm.emitted).toHaveLength(1);
    confirm.gates.resolvePermission("call-1", "allowed_once");
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("denies instead of hanging when the approver blows up", async () => {
    const gates = new InteractionGates({
      emit: () => {
        throw new Error("no channel to the approver");
      },
    });
    const pending = gates.runPermissionGate(bashGate());

    const outcome = await pending;
    expect(outcome.decision).toBe("deny");
    expect(outcome.decision === "deny" && outcome.reason).toContain("approve");
    expect(gates.snapshot()).toEqual([]);
  });

  it("denies instead of throwing when the session is torn down mid-question", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    gates.invalidateAll();
    await expect(pending).resolves.toMatchObject({ decision: "deny" });
  });
});

describe("no gate remembers another gate", () => {
  it("asks again for the same rule after an approval", async () => {
    const { gates, emitted } = makeGates();

    const first = gates.runPermissionGate(bashGate());
    gates.resolvePermission("call-1", "allowed_once");
    await expect(first).resolves.toEqual({ decision: "allow", scope: "once" });

    const second = gates.runPermissionGate(bashGate({ toolCallId: "call-2", deniedSubject: undefined }));
    expect(emitted).toHaveLength(2);

    gates.resolvePermission("call-2", "rejected");
    await expect(second).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });

  it("offers no session memo to clear", () => {
    const { gates } = makeGates();
    expect((gates as unknown as Record<string, unknown>).clearSessionMemo).toBeUndefined();
  });
});

describe("auditing is a pair", () => {
  it("records the ask and the decision against one request id", async () => {
    const { gates, audit } = makeGates();
    const pending = gates.runPermissionGate(
      bashGate({
        toolCallId: "call-9",
        targetMode: "full-access",
        justification: "need to reach a toolchain outside the project",
      }),
    );

    expect(audit).toEqual([
      {
        phase: "asked",
        requestId: "call-9",
        targetMode: "full-access",
        justification: "need to reach a toolchain outside the project",
      },
    ]);

    gates.resolvePermission("call-9", "allowed_once");
    await pending;

    expect(audit).toEqual([
      {
        phase: "asked",
        requestId: "call-9",
        targetMode: "full-access",
        justification: "need to reach a toolchain outside the project",
      },
      {
        phase: "decided",
        requestId: "call-9",
        decision: "allowed_once",
        targetMode: "full-access",
        justification: "need to reach a toolchain outside the project",
      },
    ]);
  });

  it("keeps a throwing audit sink from breaking the gate", async () => {
    const emitted: SessionEvent[] = [];
    const gates = new InteractionGates({
      emit: (event) => emitted.push(event),
      audit: () => {
        throw new Error("audit sink down");
      },
    });
    const pending = gates.runPermissionGate(bashGate());

    expect(gates.resolvePermission("call-1", "allowed_once")).toBe(true);
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });
});

describe("waiting", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("never settles a gate on its own, however long nobody answers", async () => {
    vi.useFakeTimers();
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate({ deniedSubject: undefined }));

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(gates.snapshot()).toHaveLength(1);
    expect(gates.resolvePermission("call-1", "rejected")).toBe(true);
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });
});

describe("questions are not a gate", () => {
  it("offers no way to open or settle a question, only permissions", () => {
    const { gates } = makeGates();
    const surface = gates as unknown as Record<string, unknown>;

    expect(surface.requestUserInput).toBeUndefined();
    expect(surface.resolveUserInput).toBeUndefined();
    expect(typeof gates.runPermissionGate).toBe("function");
    expect(typeof gates.resolvePermission).toBe("function");
  });

  it("keeps the snapshot to permission events only", async () => {
    const { gates, emitted } = makeGates();
    const first = gates.runPermissionGate(bashGate());
    const second = gates.runPermissionGate(
      bashGate({ toolCallId: "call-2" }),
    );

    expect(gates.snapshot()).toEqual(emitted);
    expect(gates.snapshot().map((event) => event.type)).toEqual([
      "permission_request",
      "permission_request",
    ]);

    gates.resolvePermission("call-1", "allowed_once");
    await first;
    expect(gates.snapshot()).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-2",
        command: "make -C /opt/toolchain",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      },
    ]);

    gates.resolvePermission("call-2", "rejected");
    await second;
    expect(gates.snapshot()).toEqual([]);
  });

  it("has nothing to replay before any gate opens", () => {
    const { gates } = makeGates();
    expect(gates.snapshot()).toEqual([]);
  });
});

describe("tearing down with the session", () => {
  it("invalidates every open gate", async () => {
    const { gates, emitted } = makeGates();
    const openA = gates.runPermissionGate(
      bashGate({ toolCallId: "call-2" }),
    );
    const openB = gates.runPermissionGate(
      bashGate({ toolCallId: "call-3", command: "chmod -R 777 ." }),
    );

    gates.invalidateAll();
    await expect(openA).resolves.toMatchObject({ decision: "deny" });
    await expect(openB).resolves.toMatchObject({ decision: "deny" });
    expect(gates.resolvePermission("call-2", "allowed_once")).toBe(false);
    expect(gates.snapshot()).toEqual([]);

    const again = gates.runPermissionGate(bashGate({ toolCallId: "call-4", deniedSubject: undefined }));
    expect(emitted).toHaveLength(3);
    gates.resolvePermission("call-4", "rejected");
    await expect(again).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });

  it("denies the waiting gates when they are invalidated by a disconnect or steer", async () => {
    const { gates } = makeGates();
    const first = gates.runPermissionGate(bashGate({ toolCallId: "call-1" }));
    const second = gates.runPermissionGate(bashGate({ toolCallId: "call-2" }));

    gates.invalidatePermissions();
    gates.denyPending();

    await expect(first).resolves.toMatchObject({ decision: "deny" });
    await expect(second).resolves.toMatchObject({ decision: "deny" });
    expect(gates.snapshot()).toEqual([]);
  });
});

const escalationGate = (over: Partial<PermissionGateRequest> = {}): PermissionGateRequest => ({
  toolCallId: "call-esc",
  kind: "escalation",
  command: "make -C /opt/toolchain",
  deniedSubject: "the escalation to full-access mode",
  targetMode: "full-access",
  justification: "the toolchain lives outside the project",
  ...over,
});

describe("an escalation gate", () => {
  it("puts the requested mode and the reason on the wire", async () => {
    const { gates, emitted } = makeGates();
    const pending = gates.runPermissionGate(escalationGate());

    expect(emitted).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-esc",
        command: "make -C /opt/toolchain",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      },
    ]);

    gates.resolvePermission("call-esc", "allowed_once");
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("cancels instead of hanging when the tool call is aborted", async () => {
    const { gates, audit } = makeGates();
    const controller = new AbortController();
    const pending = gates.runPermissionGate(escalationGate({ signal: controller.signal }));

    controller.abort();

    await expect(pending).resolves.toMatchObject({ decision: "deny" });
    const outcome = await pending;
    expect(outcome.decision === "deny" && outcome.reason).toContain("cancelled");
    expect(gates.resolvePermission("call-esc", "allowed_once")).toBe(false);
    expect(gates.snapshot()).toEqual([]);
    expect(audit.at(-1)).toMatchObject({ phase: "decided", decision: "cancelled" });
  });

  it("does not let a late abort overrule the answer already given", async () => {
    const { gates } = makeGates();
    const controller = new AbortController();
    const pending = gates.runPermissionGate(escalationGate({ signal: controller.signal }));

    gates.resolvePermission("call-esc", "allowed_once");
    controller.abort();

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("denies an escalation outright in a session that never asks, and says which mode", async () => {
    const { gates, emitted } = makeGates({ policy: NEVER_ASK });

    const outcome = await gates.runPermissionGate(escalationGate());

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("full-access");
    expect(reason).toContain("escalation");
    expect(reason).toContain("never asks");
    expect(emitted).toEqual([]);
  });
});
