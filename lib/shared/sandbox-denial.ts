import type { SandboxMode } from "./sandbox-policy";

export const SANDBOX_DENIAL_RETRY_HINT =
  "If this access is genuinely needed, retry once with the narrowest wider sandbox mode that still suffices, passing sandbox_permissions and a justification; the user approves it for that call only.";

export function sandboxDenialMarker(mode: SandboxMode): string {
  return `[sandbox: file access denied under ${mode} mode]`;
}

export function sandboxDenialText(mode: SandboxMode): string {
  return `${sandboxDenialMarker(mode)} ${SANDBOX_DENIAL_RETRY_HINT}`;
}
