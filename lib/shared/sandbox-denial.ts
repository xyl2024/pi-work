import type { SandboxMode } from "./sandbox-policy";

export const SANDBOX_APPROVAL_OUTCOMES =
  "allow this call alone or switch the whole session to that mode";

export const SANDBOX_DENIAL_RETRY_HINT = `If this access is genuinely needed, retry once with the narrowest wider sandbox mode that still suffices, passing sandbox_permissions and a justification; the user decides whether to ${SANDBOX_APPROVAL_OUTCOMES}.`;

export function sandboxDenialMarker(mode: SandboxMode): string {
  return `[sandbox: file access denied under ${mode} mode]`;
}

export function sandboxDenialText(mode: SandboxMode): string {
  return `${sandboxDenialMarker(mode)} ${SANDBOX_DENIAL_RETRY_HINT}`;
}

export function sandboxEscalationSubject(mode: SandboxMode): string {
  return `the escalation to ${mode} mode`;
}

export function sandboxEscalationRefusedText(mode: SandboxMode, reason: string): string {
  return `${sandboxDenialMarker(mode)} ${reason} — so this call did not run. Do not retry the same escalation: narrow the request, or tell the user what you need and let them decide.`;
}

export const SANDBOX_ESCALATION_PARAMETER_HINT =
  'Retry once with both parameters — sandbox_permissions "workspace-write" or "full-access", plus a justification a user can judge — or drop both.';

export function sandboxEscalationParameterErrorText(reason: string): string {
  return `Invalid sandbox escalation parameters: ${reason}. ${SANDBOX_ESCALATION_PARAMETER_HINT} The call did not run.`;
}
