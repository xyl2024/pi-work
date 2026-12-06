import { describe, expect, it } from "vitest";
import {
  DEFAULT_SANDBOX_POLICY,
  LEGACY_PERMISSION_MODES,
  sandboxBadgeDescription,
  sandboxBadgeOf,
  isApprovalPolicy,
  isLegacyPermissionMode,
  isSandboxMode,
  isSandboxPolicy,
  parseSandboxPolicy,
  readSandboxPolicyChoice,
  sameSandboxPolicy,
  SANDBOX_POLICY_FIELD_ERROR,
} from "@/lib/shared/sandbox-policy";

describe("sandbox policy vocabulary", () => {
  it("starts a session able to write the project, asking first", () => {
    expect(DEFAULT_SANDBOX_POLICY).toEqual({ mode: "workspace-write", approval: "ask" });
  });

  it("reads its own shape", () => {
    expect(parseSandboxPolicy({ mode: "read-only", approval: "never" })).toEqual({
      mode: "read-only",
      approval: "never",
    });
    expect(parseSandboxPolicy({ mode: "full-access", approval: "ask" })).toEqual({
      mode: "full-access",
      approval: "ask",
    });
  });

  it("maps the three legacy values onto modes and approval policies", () => {
    expect(parseSandboxPolicy("confirm")).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(parseSandboxPolicy("full_access")).toEqual({ mode: "full-access", approval: "never" });
    expect(parseSandboxPolicy("auto_deny")).toEqual({ mode: "workspace-write", approval: "ask" });
  });

  it("maps a legacy sidecar body that only carries a mode field", () => {
    expect(parseSandboxPolicy({ mode: "confirm" })).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
    expect(parseSandboxPolicy({ mode: "full_access", updatedAt: "2026-01-01T00:00:00.000Z" })).toEqual({
      mode: "full-access",
      approval: "never",
    });
  });

  it("falls back to the default for anything it cannot read", () => {
    for (const value of [undefined, null, "", "nonsense", 42, {}, { mode: "unsafe" }, [], { mode: "read-only" }]) {
      expect(parseSandboxPolicy(value)).toEqual(DEFAULT_SANDBOX_POLICY);
    }
  });

  it("recognises only the closed sets", () => {
    expect(isSandboxMode("read-only")).toBe(true);
    expect(isSandboxMode("workspace-write")).toBe(true);
    expect(isSandboxMode("full-access")).toBe(true);
    expect(isSandboxMode("confirm")).toBe(false);
    expect(isApprovalPolicy("ask")).toBe(true);
    expect(isApprovalPolicy("never")).toBe(true);
    expect(isApprovalPolicy("auto")).toBe(false);
    expect(isSandboxPolicy({ mode: "read-only", approval: "ask" })).toBe(true);
    expect(isSandboxPolicy({ mode: "read-only" })).toBe(false);
    expect(isSandboxPolicy("read-only")).toBe(false);
  });

  it("keeps the legacy values readable without letting them become a policy", () => {
    expect(LEGACY_PERMISSION_MODES).toEqual(["confirm", "full_access", "auto_deny"]);
    for (const legacy of LEGACY_PERMISSION_MODES) {
      expect(isLegacyPermissionMode(legacy)).toBe(true);
      expect(isSandboxMode(legacy)).toBe(false);
      expect(isSandboxPolicy({ mode: legacy, approval: "ask" })).toBe(false);
    }
    expect(isLegacyPermissionMode("read-only")).toBe(false);
  });

  it("reads unattended as the default policy rather than a third tier", () => {
    expect(parseSandboxPolicy("auto_deny")).toEqual(DEFAULT_SANDBOX_POLICY);
  });

  it("describes what the badge's mode does to files, not what it asks", () => {
    const fullAccess = sandboxBadgeOf({ mode: "full-access", approval: "ask" });
    const readOnly = sandboxBadgeOf({ mode: "read-only", approval: "never" });
    expect(fullAccess).toBe("full-access");
    expect(readOnly).toBe("read-only");
    expect(sandboxBadgeDescription("full-access")).toBe("This session can write anywhere.");
    expect(sandboxBadgeDescription("read-only")).toBe("This session can read but not write.");
    expect(sandboxBadgeOf({ mode: "full-access", approval: "never" })).toBe("full-access");
  });

  it("compares by value", () => {
    expect(sameSandboxPolicy({ mode: "read-only", approval: "ask" }, { mode: "read-only", approval: "ask" })).toBe(true);
    expect(sameSandboxPolicy({ mode: "read-only", approval: "ask" }, { mode: "read-only", approval: "never" })).toBe(false);
  });
});

describe("reading the sandbox policy field of a config body", () => {
  it("reports an absent field so the caller picks its own default", () => {
    expect(readSandboxPolicyChoice({})).toEqual({ kind: "absent" });
    expect(readSandboxPolicyChoice({ sandboxPolicy: null })).toEqual({ kind: "absent" });
  });

  it("reads the new shape and the legacy field name", () => {
    expect(readSandboxPolicyChoice({ sandboxPolicy: { mode: "read-only", approval: "never" } })).toEqual({
      kind: "ok",
      policy: { mode: "read-only", approval: "never" },
    });
    expect(readSandboxPolicyChoice({ permissionMode: "full_access" })).toEqual({
      kind: "ok",
      policy: { mode: "full-access", approval: "never" },
    });
  });

  it("reports a malformed field instead of guessing", () => {
    expect(readSandboxPolicyChoice({ sandboxPolicy: { mode: "yolo", approval: "ask" } })).toEqual({
      kind: "invalid",
    });
    expect(readSandboxPolicyChoice({ sandboxPolicy: "yolo" })).toEqual({ kind: "invalid" });
  });

  it("spells out the accepted shape in one message", () => {
    expect(SANDBOX_POLICY_FIELD_ERROR).toBe(
      "sandboxPolicy must be { mode: one of read-only, workspace-write, full-access; approval: one of ask, never }",
    );
  });
});
