import type { SandboxMode } from "../../shared/sandbox-policy";
import type { ConfineResult, SandboxEnforcement } from "./contracts";

interface BackendDialect {
  readonly denial: readonly string[];
  readonly failure: readonly string[];
}

const DIALECTS: Record<string, BackendDialect> = {
  bwrap: { denial: ["read-only file system"], failure: ["bwrap:"] },
  seatbelt: { denial: ["operation not permitted"], failure: ["sandbox-exec:"] },
};

export type SandboxStderrVerdict = "denied" | "backend-failed" | "none";

export function classifySandboxStderr(backend: string | null, stderrTail: string): SandboxStderrVerdict {
  if (backend === null) return "none";
  const dialect = DIALECTS[backend];
  if (!dialect) return "none";
  const text = stderrTail.toLowerCase();
  if (dialect.denial.some((signature) => text.includes(signature))) return "denied";
  if (dialect.failure.some((signature) => text.includes(signature))) return "backend-failed";
  return "none";
}

export type SandboxFailureKind = "no-backend" | "backend-failed";

export interface SandboxCallReport {
  readonly mode: SandboxMode;
  readonly denied: boolean;
  readonly enforcement: SandboxEnforcement;
  readonly failure: SandboxFailureKind | null;
  readonly note: string | null;
}

export function sandboxRefusalReport(
  mode: SandboxMode,
  refusal: Exclude<ConfineResult, { kind: "confined" }>,
): SandboxCallReport {
  if (refusal.kind === "no-backend") {
    return { mode, denied: false, enforcement: "none", failure: "no-backend", note: sandboxUnavailableMessage(refusal.reason) };
  }
  return {
    mode,
    denied: false,
    enforcement: "none",
    failure: "backend-failed",
    note: sandboxBackendFailedMessage(refusal.backend, refusal.reason),
  };
}

export function sandboxDenialMarker(mode: SandboxMode): string {
  return [
    `[sandbox: file access denied under ${mode} mode]`,
    "The sandbox blocked this write. Retry once with a wider mode that is just enough for the command, and give a justification; otherwise choose a path the current mode allows.",
  ].join("\n");
}

export function sandboxUnavailableMessage(reason: string): string {
  return [
    "[sandbox: unavailable]",
    `This platform has no working sandbox backend (${reason}), so the command was not executed. Tell the user that commands cannot run here until a sandbox backend is available; do not retry the same command or drop the sandbox.`,
  ].join("\n");
}

export function sandboxBackendFailedMessage(backend: string, reason: string): string {
  return [
    "[sandbox: backend failed]",
    `The sandbox backend (${backend}) failed before the command started (${reason}), so the command was not executed. This is an environment problem, not a policy decision: do not change the command or its sandbox mode, and tell the user.`,
  ].join("\n");
}
