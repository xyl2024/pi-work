import type { SandboxEnforcement, SandboxMode } from "./sandbox-policy";

export interface SandboxCapability {
  readonly backend: string | null;
  readonly enforcement: SandboxEnforcement;
  readonly detail: string | null;
}

export interface SandboxModeChoice {
  readonly available: boolean;
  readonly note: string | null;
}

const NO_BACKEND_NOTE = "No sandbox on this device: commands do not run in this mode.";
const PARTIAL_NOTE = "Partial enforcement: writes outside this project can still get through.";

export function sandboxModeChoice(
  capability: SandboxCapability | null,
  mode: SandboxMode,
): SandboxModeChoice {
  if (mode === "full-access" || capability === null) return { available: true, note: null };
  if (capability.backend === null) return { available: false, note: NO_BACKEND_NOTE };
  if (capability.enforcement === "partial") return { available: true, note: PARTIAL_NOTE };
  return { available: true, note: null };
}

export function sandboxCapabilityDiagnostic(capability: SandboxCapability): string {
  if (capability.backend === null) {
    return `no backend · ${capability.detail ?? "no reason reported"}`;
  }
  return `${capability.backend} · ${capability.enforcement} enforcement`;
}
