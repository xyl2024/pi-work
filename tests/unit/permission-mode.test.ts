import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_BACKGROUND_PERMISSION_MODE,
  isBackgroundPermissionMode,
  isPermissionMode,
  isBackgroundSessionSource,
  isSessionPermissionMode,
  resolveBackgroundPermissionMode,
  resolveRequestedPermissionMode,
} from "@/lib/shared/permission-mode";

const root = mkdtempSync(join(tmpdir(), "pi-work-permission-mode-"));

let evaluateDangerousCommand: typeof import("@/lib/server/dangerous-patterns")["evaluateDangerousCommand"];
let readConfig: typeof import("@/lib/server/config")["readConfig"];
let writeConfig: typeof import("@/lib/server/config")["writeConfig"];

beforeAll(async () => {
  process.env.PI_WORK_DATA_DIR = root;
  vi.resetModules();
  ({ evaluateDangerousCommand } = await import("@/lib/server/dangerous-patterns"));
  ({ readConfig, writeConfig } = await import("@/lib/server/config"));
}, 60_000);

beforeEach(() => {
  globalThis.__piWorkConfigCache = undefined;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(root, { recursive: true, force: true });
});

function setUserRules(rules: { name: string; pattern: string }[]): void {
  const base = readConfig();
  writeConfig({
    ...base,
    dangerous_patterns: { ...base.dangerous_patterns, rules },
  });
}

describe("evaluateDangerousCommand × permission mode", () => {
  beforeEach(() => {
    setUserRules([{ name: "run-pytest", pattern: "\\bpytest\\b" }]);
  });

  it("hard-blocks self-protection in confirm mode", () => {
    expect(evaluateDangerousCommand("pkill node", "confirm")).toEqual({
      kind: "self_protected",
      reason: expect.any(String),
    });
  });

  it("still hard-blocks self-protection in full access", () => {
    expect(evaluateDangerousCommand("pkill node", "full_access")).toEqual({
      kind: "self_protected",
      reason: expect.any(String),
    });
    expect(evaluateDangerousCommand("shutdown -h now", "full_access").kind).toBe("self_protected");
  });

  it("asks on a user rule in confirm mode and stays quiet in full access", () => {
    expect(evaluateDangerousCommand("pytest -q", "confirm")).toEqual({
      kind: "matched",
      ruleName: "run-pytest",
      source: "user",
    });
    expect(evaluateDangerousCommand("pytest -q", "full_access")).toEqual({ kind: "none" });
  });

  it("asks on a built-in rule in confirm mode and stays quiet in full access", () => {
    expect(evaluateDangerousCommand("rm -rf build", "confirm")).toEqual({
      kind: "matched",
      ruleName: "rm -rf",
      source: "builtin",
    });
    expect(evaluateDangerousCommand("rm -rf build", "full_access")).toEqual({ kind: "none" });
  });

  it("never asks about a command no rule matches, in either mode", () => {
    expect(evaluateDangerousCommand("git status", "confirm")).toEqual({ kind: "none" });
    expect(evaluateDangerousCommand("git status", "full_access")).toEqual({ kind: "none" });
  });

  it("still reports the match in auto-deny so the gate decides", () => {
    expect(evaluateDangerousCommand("pytest -q", "auto_deny")).toEqual({
      kind: "matched",
      ruleName: "run-pytest",
      source: "user",
    });
    expect(evaluateDangerousCommand("rm -rf build", "auto_deny")).toEqual({
      kind: "matched",
      ruleName: "rm -rf",
      source: "builtin",
    });
  });

  it("hard-blocks self-protection in auto-deny too", () => {
    expect(evaluateDangerousCommand("pkill no" + "de", "auto_deny")).toEqual({
      kind: "self_protected",
      reason: expect.any(String),
    });
    expect(evaluateDangerousCommand("shutdown -h now", "auto_deny").kind).toBe("self_protected");
  });

  it("never matches an empty command in auto-deny", () => {
    expect(evaluateDangerousCommand("   ", "auto_deny")).toEqual({ kind: "none" });
  });

  it("defaults to confirm when the mode is omitted", () => {
    expect(evaluateDangerousCommand("pytest -q").kind).toBe("matched");
  });

  it("treats an unknown mode as confirm, never as full access", () => {
    expect(evaluateDangerousCommand("pytest -q", "yolo" as never).kind).toBe("matched");
  });
});

describe("isPermissionMode", () => {
  it("accepts exactly the two modes", () => {
    expect(isPermissionMode("confirm")).toBe(true);
    expect(isPermissionMode("full_access")).toBe(true);
    for (const value of ["", "full access", "FULL_ACCESS", "auto_deny", "yolo", null, undefined, 1, {}]) {
      expect(isPermissionMode(value)).toBe(false);
    }
  });
});

describe("background permission modes", () => {
  it("accepts exactly full access and auto-deny", () => {
    expect(isBackgroundPermissionMode("full_access")).toBe(true);
    expect(isBackgroundPermissionMode("auto_deny")).toBe(true);
    for (const value of ["confirm", "", "full access", "AUTO_DENY", "yolo", null, undefined, 1, {}]) {
      expect(isBackgroundPermissionMode(value)).toBe(false);
    }
  });

  it("falls back to auto-deny for empty, null and unknown values", () => {
    expect(DEFAULT_BACKGROUND_PERMISSION_MODE).toBe("auto_deny");
    for (const value of [undefined, null, "", "confirm", "yolo", 1]) {
      expect(resolveBackgroundPermissionMode(value)).toBe("auto_deny");
    }
    expect(resolveBackgroundPermissionMode("full_access")).toBe("full_access");
  });

  it("treats the runtime mode as the union of the two sets", () => {
    for (const value of ["confirm", "full_access", "auto_deny"]) {
      expect(isSessionPermissionMode(value)).toBe(true);
    }
    for (const value of ["", "yolo", null, 1, {}]) {
      expect(isSessionPermissionMode(value)).toBe(false);
    }
  });
});

describe("isBackgroundSessionSource", () => {
  it("keeps h5 a foreground source", () => {
    expect(isBackgroundSessionSource("h5")).toBe(false);
    expect(isBackgroundSessionSource("user")).toBe(false);
    expect(isBackgroundSessionSource("scheduled")).toBe(true);
    expect(isBackgroundSessionSource("subagent")).toBe(true);
  });
});

describe("h5 permission modes", () => {
  it("accepts confirm and full access and rejects auto-deny", () => {
    expect(isPermissionMode("confirm")).toBe(true);
    expect(isPermissionMode("full_access")).toBe(true);
    expect(isPermissionMode("auto_deny")).toBe(false);
  });

  it("still hard-blocks self-protection in both h5 modes", () => {
    expect(evaluateDangerousCommand("pkill node", "confirm")).toMatchObject({
      kind: "self_protected",
    });
    expect(evaluateDangerousCommand("shutdown -h now", "full_access")).toMatchObject({
      kind: "self_protected",
    });
  });
});

describe("resolveRequestedPermissionMode", () => {
  it("lets an explicit foreground mode win over the sidecar", () => {
    expect(resolveRequestedPermissionMode("h5", "confirm")).toBe("confirm");
    expect(resolveRequestedPermissionMode("user", "full_access")).toBe("full_access");
  });

  it("falls back to the sidecar when a foreground start asks for nothing", () => {
    expect(resolveRequestedPermissionMode("user", undefined)).toBeNull();
    expect(resolveRequestedPermissionMode("h5", undefined)).toBeNull();
  });

  it("keeps a background source on the background tiers", () => {
    expect(resolveRequestedPermissionMode("scheduled", undefined)).toBe("auto_deny");
    expect(resolveRequestedPermissionMode("subagent", "full_access")).toBe("full_access");
  });
});
