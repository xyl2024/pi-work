import { describe, expect, it } from "vitest";
import {
  SANDBOX_MODES,
  type SandboxMode,
} from "@/lib/shared/sandbox-policy";
import {
  sandboxCapabilityDiagnostic,
  sandboxModeChoice,
  type SandboxCapability,
} from "@/lib/shared/sandbox-capability";

const FULL: SandboxCapability = { backend: "bwrap", enforcement: "full", detail: null };
const PARTIAL: SandboxCapability = { backend: "acl", enforcement: "partial", detail: null };
const NONE: SandboxCapability = {
  backend: null,
  enforcement: "none",
  detail: "no sandbox backend for win32",
};

const RESTRICTED: readonly SandboxMode[] = ["read-only", "workspace-write"];

function notesOf(capability: SandboxCapability): string[] {
  return SANDBOX_MODES.map((mode) => sandboxModeChoice(capability, mode).note).filter(
    (note): note is string => note !== null,
  );
}

describe("sandbox mode availability", () => {
  it("offers every mode without a caveat when the platform enforces fully", () => {
    for (const mode of SANDBOX_MODES) {
      expect(sandboxModeChoice(FULL, mode)).toEqual({ available: true, note: null });
    }
  });

  it("marks read-only and write-this-project unavailable when no backend exists", () => {
    for (const mode of RESTRICTED) {
      expect(sandboxModeChoice(NONE, mode)).toEqual({
        available: false,
        note: "No sandbox on this device: commands do not run in this mode.",
      });
    }
    expect(sandboxModeChoice(NONE, "full-access")).toEqual({ available: true, note: null });
  });

  it("keeps partial enforcement usable but says it is partial", () => {
    for (const mode of RESTRICTED) {
      expect(sandboxModeChoice(PARTIAL, mode)).toEqual({
        available: true,
        note: "Partial enforcement: writes outside this project can still get through.",
      });
    }
    expect(sandboxModeChoice(PARTIAL, "full-access")).toEqual({ available: true, note: null });
  });

  it("asks nothing of an unknown capability instead of disabling a mode that might work", () => {
    expect(sandboxModeChoice(null, "read-only")).toEqual({ available: true, note: null });
  });

  it("never names the backend implementation in what the user reads", () => {
    const words = ["bwrap", "bubblewrap", "seatbelt", "sandbox-exec"];
    for (const capability of [FULL, PARTIAL, NONE]) {
      for (const note of notesOf(capability)) {
        for (const word of words) expect(note.toLowerCase()).not.toContain(word);
      }
    }
  });

  it("spells out the probe result for diagnostics", () => {
    expect(sandboxCapabilityDiagnostic(FULL)).toBe("bwrap · full enforcement");
    expect(sandboxCapabilityDiagnostic(PARTIAL)).toBe("acl · partial enforcement");
    expect(sandboxCapabilityDiagnostic(NONE)).toBe("no backend · no sandbox backend for win32");
  });
});
