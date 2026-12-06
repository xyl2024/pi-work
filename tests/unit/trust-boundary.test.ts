import { describe, expect, it } from "vitest";
import {
  LOOPBACK_HOST,
  authDisabledRequested,
  resolveTerminalHost,
  trustBoundary,
} from "@/lib/shared/trust-boundary";

describe("authDisabledRequested", () => {
  it("only accepts explicit truthy values, ignoring whitespace and case", () => {
    for (const value of ["1", "true", "YES", " on "]) {
      expect(authDisabledRequested({ PI_WORK_AUTH_DISABLED: value })).toBe(true);
    }
    for (const value of [undefined, "", " ", "0", "false", "off", "no", "typo"]) {
      expect(authDisabledRequested({ PI_WORK_AUTH_DISABLED: value })).toBe(false);
    }
  });
});

describe("trustBoundary", () => {
  const credentials = { username: "admin", password: "admin" };

  it("keeps the credential signer and the login page", () => {
    const boundary = trustBoundary({ credentials });

    expect(boundary.loginEnabled).toBe(true);
    expect(boundary.authDisabled).toBe(false);
    expect(boundary.sessionKeyMaterial).toBe("pi-work-auth:admin:admin");
  });

  it("closes login and signs nothing when server auth is explicitly disabled", () => {
    expect(trustBoundary({ credentials, authDisabled: true }))
      .toMatchObject({ authDisabled: true, loginEnabled: false, sessionKeyMaterial: null });
  });
});

describe("resolveTerminalHost", () => {
  it("binds loopback by default", () => {
    expect(resolveTerminalHost({ env: {} })).toBe(LOOPBACK_HOST);
  });

  it("honours PI_WORK_TERMINAL_HOST", () => {
    expect(resolveTerminalHost({ env: { PI_WORK_TERMINAL_HOST: "0.0.0.0" } })).toBe(
      "0.0.0.0",
    );
  });
});
