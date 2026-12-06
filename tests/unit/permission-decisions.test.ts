import { describe, expect, it } from "vitest";
import {
  PERMISSION_DECISIONS,
  SESSION_PERMISSION_DECISIONS,
  isPermissionDecision,
  isSessionPermissionDecision,
} from "@/lib/shared/permission-decisions";

describe("permission decision vocabulary", () => {
  it("keeps one closed word list with the answers a person can give as its first two", () => {
    expect(PERMISSION_DECISIONS).toEqual([
      "allowed_once",
      "rejected",
      "cancelled",
      "unavailable",
    ]);
    expect(SESSION_PERMISSION_DECISIONS).toEqual(PERMISSION_DECISIONS.slice(0, 2));
  });

  it("holds the gate decisions nobody can answer out of the answer set", () => {
    for (const decision of ["cancelled", "unavailable"]) {
      expect(isPermissionDecision(decision)).toBe(true);
      expect(isSessionPermissionDecision(decision)).toBe(false);
    }
    for (const decision of ["allowed_once", "rejected"]) {
      expect(isSessionPermissionDecision(decision)).toBe(true);
    }
    for (const value of ["allow_once", "deny", "allow_similar", "", null, 42]) {
      expect(isPermissionDecision(value)).toBe(false);
      expect(isSessionPermissionDecision(value)).toBe(false);
    }
  });
});
