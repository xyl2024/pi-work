import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_PERMISSION_MODE,
  isBackgroundPermissionMode,
  isBackgroundSessionSource,
  isPermissionMode,
  isSessionPermissionMode,
  resolveBackgroundPermissionMode,
  resolveRequestedPermissionMode,
} from "@/lib/shared/permission-mode";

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
