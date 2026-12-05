import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InteractionGates,
  type PermissionGateRequest,
} from "@/lib/server/interaction-gates";
import type { SessionEvent } from "@/lib/shared/session-events";

function makeGates(
  permissionMode?: () => "confirm" | "full_access" | "auto_deny",
) {
  const emitted: SessionEvent[] = [];
  const gates = new InteractionGates({
    emit: (event) => emitted.push(event),
    ...(permissionMode ? { permissionMode } : {}),
  });
  return { gates, emitted };
}

const bashGate = (over: Partial<PermissionGateRequest> = {}): PermissionGateRequest => ({
  toolCallId: "call-1",
  rule: "rm-rf",
  command: "rm -rf /",
  what: 'the dangerous-command rule "rm-rf"',
  timeoutMs: null,
  ...over,
});

describe("opening and deciding a gate", () => {
  it("emits the wire event and hands the decision back to the waiter", async () => {
    const { gates, emitted } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    expect(emitted).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-1",
        ruleName: "rm-rf",
        command: "rm -rf /",
      },
    ]);

    expect(gates.resolvePermission("call-1", "allow_once")).toBe(true);
    await expect(pending).resolves.toEqual({ decision: "allow" });
  });

  it("returns false for a gate that does not exist instead of throwing", () => {
    const { gates } = makeGates();
    expect(gates.resolvePermission("never-opened", "allow_once")).toBe(false);
  });
});

describe("one gate per tool call id", () => {
  it("does not open a second gate for the same id, and settles every waiter", async () => {
    const { gates, emitted } = makeGates();
    const first = gates.runPermissionGate(bashGate());
    const second = gates.runPermissionGate(bashGate({ command: "rm -rf /tmp" }));

    expect(emitted).toHaveLength(1);

    gates.resolvePermission("call-1", "allow_once");
    await expect(first).resolves.toEqual({ decision: "allow" });
    await expect(second).resolves.toEqual({ decision: "allow" });
  });
});

describe("refusing", () => {
  it("turns the user's denial into a reason", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate());

    gates.resolvePermission("call-1", "deny");
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });

  it("names what was denied when the call site says so", async () => {
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(
      bashGate({ deniedSubject: "index creation" }),
    );

    gates.resolvePermission("call-1", "deny");
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user: index creation",
    });
  });

  it("refuses auto-deny sessions outright, with a readable reason and no gate at all", async () => {
    const { gates, emitted } = makeGates(() => "auto_deny");
    const outcome = await gates.runPermissionGate(bashGate());

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain('the dangerous-command rule "rm-rf"');
    expect(reason).toContain("unattended session");
    expect(reason).toContain("configured to auto-deny");
    expect(reason).toContain("safe alternative");
    expect(reason).toContain("run manually");
    expect(emitted).toEqual([]);
    expect(gates.snapshot()).toEqual([]);
    expect(gates.resolvePermission("call-1", "allow_once")).toBe(false);
  });

  it("opens the ordinary gate when the mode allows confirmation", async () => {
    const confirm = makeGates(() => "confirm");
    const pending = confirm.gates.runPermissionGate(bashGate());

    expect(confirm.emitted).toHaveLength(1);
    confirm.gates.resolvePermission("call-1", "allow_once");
    await expect(pending).resolves.toEqual({ decision: "allow" });
  });
});

describe("auto-deny ignores the session memo", () => {
  it("does not let a remembered rule outrank auto-deny", async () => {
    let mode: "confirm" | "auto_deny" = "confirm";
    const { gates, emitted } = makeGates(() => mode);

    const remembered = gates.runPermissionGate(bashGate());
    gates.resolvePermission("call-1", "allow_similar");
    await expect(remembered).resolves.toEqual({ decision: "allow" });

    mode = "auto_deny";
    const denied = await gates.runPermissionGate(bashGate({ toolCallId: "call-2" }));
    expect(denied.decision).toBe("deny");
    expect(emitted).toHaveLength(1);
  });
});

describe("always allow", () => {
  it("remembers only its own rule, for this session", async () => {
    const { gates, emitted } = makeGates();

    const remembered = gates.runPermissionGate(bashGate());
    gates.resolvePermission("call-1", "allow_similar");
    await expect(remembered).resolves.toEqual({ decision: "allow" });

    await expect(
      gates.runPermissionGate(bashGate({ toolCallId: "call-2" })),
    ).resolves.toEqual({ decision: "allow" });
    expect(emitted).toHaveLength(1);

    const other = gates.runPermissionGate(
      bashGate({
        toolCallId: "call-3",
        rule: "git-push",
        command: "git push --force",
        what: 'the dangerous-command rule "git-push"',
      }),
    );
    expect(emitted).toHaveLength(2);

    gates.resolvePermission("call-3", "allow_once");
    await expect(other).resolves.toEqual({ decision: "allow" });
  });
});

describe("deadlines", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("auto-denies at the deadline and drops the gate", async () => {
    vi.useFakeTimers();
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate({ timeoutMs: 300_000 }));

    vi.advanceTimersByTime(300_000);
    await expect(pending).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
    expect(gates.resolvePermission("call-1", "allow_once")).toBe(false);
  });

  it("never reaps a gate that was given no deadline", async () => {
    vi.useFakeTimers();
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(bashGate({ timeoutMs: null }));

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(gates.resolvePermission("call-1", "deny")).toBe(true);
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
      bashGate({ toolCallId: "call-2", rule: "git-push" }),
    );

    expect(gates.snapshot()).toEqual(emitted);
    expect(gates.snapshot().map((event) => event.type)).toEqual([
      "permission_request",
      "permission_request",
    ]);

    gates.resolvePermission("call-1", "allow_once");
    await first;
    expect(gates.snapshot()).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-2",
        ruleName: "git-push",
        command: "rm -rf /",
      },
    ]);

    gates.resolvePermission("call-2", "deny");
    await second;
    expect(gates.snapshot()).toEqual([]);
  });

  it("has nothing to replay before any gate opens", () => {
    const { gates } = makeGates();
    expect(gates.snapshot()).toEqual([]);
  });
});

describe("tearing down with the session", () => {
  it("invalidates every open gate and forgets the session memo", async () => {
    const { gates, emitted } = makeGates();

    const remembered = gates.runPermissionGate(bashGate());
    gates.resolvePermission("call-1", "allow_similar");
    await expect(remembered).resolves.toEqual({ decision: "allow" });

    const openA = gates.runPermissionGate(
      bashGate({ toolCallId: "call-2", rule: "git-push" }),
    );
    const openB = gates.runPermissionGate(
      bashGate({ toolCallId: "call-3", rule: "chmod-777", command: "chmod -R 777 ." }),
    );

    gates.invalidateAll();
    await expect(openA).rejects.toBe("destroyed");
    await expect(openB).rejects.toBe("destroyed");
    expect(gates.resolvePermission("call-2", "allow_once")).toBe(false);
    expect(gates.snapshot()).toEqual([]);

    const again = gates.runPermissionGate(bashGate({ toolCallId: "call-4" }));
    expect(emitted).toHaveLength(4);
    gates.resolvePermission("call-4", "deny");
    await expect(again).resolves.toEqual({
      decision: "deny",
      reason: "Denied by user",
    });
  });
});
