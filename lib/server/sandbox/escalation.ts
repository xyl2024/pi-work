import { Type } from "typebox";
import {
  SANDBOX_MODES,
  type SandboxMode,
  type SandboxPolicy,
} from "../../shared/sandbox-policy";
import {
  sandboxEscalationParameterErrorText,
  sandboxEscalationRefusedText,
} from "../../shared/sandbox-denial";
import type { SandboxCallReport } from "./outcome";

export const REQUESTABLE_SANDBOX_MODES = ["workspace-write", "full-access"] as const;

export type EscalationPlan =
  | { kind: "none" }
  | { kind: "invalid"; reason: string }
  | { kind: "settled"; mode: SandboxMode }
  | { kind: "ask"; mode: SandboxMode; justification: string };

export function withCallMode(
  policy: SandboxPolicy | null,
  mode: SandboxMode | null,
): SandboxPolicy | null {
  if (!policy || !mode || policy.mode === mode) return policy;
  return { ...policy, mode };
}

interface EscalationParameters {
  sandbox_permissions?: unknown;
  justification?: unknown;
}

export const NO_BASE_MODE_REASON =
  "sandbox_permissions needs a sandbox mode to escalate from, and this call has none";

function present(value: unknown): unknown {
  if (value === null) return undefined;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "null" || trimmed === "undefined" ? undefined : value;
}

function escalationParametersOf(params: unknown): EscalationParameters {
  const record = (params ?? {}) as EscalationParameters;
  return {
    sandbox_permissions: present(record.sandbox_permissions),
    justification: present(record.justification),
  };
}

function carriesEscalation(record: EscalationParameters): boolean {
  return record.sandbox_permissions !== undefined || record.justification !== undefined;
}

function isRequestableMode(value: unknown): value is (typeof REQUESTABLE_SANDBOX_MODES)[number] {
  return typeof value === "string" && (REQUESTABLE_SANDBOX_MODES as readonly string[]).includes(value);
}

function modeRank(mode: SandboxMode): number {
  return SANDBOX_MODES.indexOf(mode);
}

export function planEscalation(params: unknown, current: SandboxMode): EscalationPlan {
  const record = escalationParametersOf(params);
  const target = record.sandbox_permissions;
  const justification = record.justification;
  if (!carriesEscalation(record)) return { kind: "none" };
  if (target === undefined || justification === undefined) {
    return { kind: "invalid", reason: "sandbox_permissions and justification must be passed together" };
  }
  if (!isRequestableMode(target)) {
    return {
      kind: "invalid",
      reason: `sandbox_permissions must be one of ${REQUESTABLE_SANDBOX_MODES.join(", ")}`,
    };
  }
  if (typeof justification !== "string" || justification.trim().length === 0) {
    return { kind: "invalid", reason: "justification must be a non-empty reason for the wider mode" };
  }
  if (modeRank(target) > modeRank(current)) {
    return { kind: "ask", mode: target, justification: justification.trim() };
  }
  return { kind: "settled", mode: current };
}

export interface EscalationAsk {
  toolCallId: string;
  subject: string;
  currentMode: SandboxMode;
  targetMode: SandboxMode;
  justification: string;
  signal?: AbortSignal;
}

export type EscalationVerdict = { decision: "allow" } | { decision: "deny"; reason: string };

export type EscalationAsker = (ask: EscalationAsk) => Promise<EscalationVerdict>;

export type CallSandbox =
  | { kind: "mode"; mode: SandboxMode | null }
  | { kind: "invalid"; text: string }
  | { kind: "refused"; mode: SandboxMode; text: string };

export async function resolveCallSandbox(input: {
  params: unknown;
  toolCallId: string;
  subject: string;
  baseMode: SandboxMode | null;
  signal?: AbortSignal;
  ask: EscalationAsker | null;
}): Promise<CallSandbox> {
  const baseMode = input.baseMode;
  if (baseMode === null) {
    if (!carriesEscalation(escalationParametersOf(input.params))) return { kind: "mode", mode: null };
    return { kind: "invalid", text: sandboxEscalationParameterErrorText(NO_BASE_MODE_REASON) };
  }
  const plan = planEscalation(input.params, baseMode);
  if (plan.kind === "none") return { kind: "mode", mode: null };
  if (plan.kind === "invalid") {
    return { kind: "invalid", text: sandboxEscalationParameterErrorText(plan.reason) };
  }
  if (plan.kind === "settled") return { kind: "mode", mode: plan.mode };

  const verdict = await verdictOf(input, plan.mode, plan.justification);
  if (verdict.decision === "allow") return { kind: "mode", mode: plan.mode };
  return { kind: "refused", mode: baseMode, text: sandboxEscalationRefusedText(baseMode, verdict.reason) };
}

async function verdictOf(
  input: Parameters<typeof resolveCallSandbox>[0],
  targetMode: SandboxMode,
  justification: string,
): Promise<EscalationVerdict> {
  if (!input.ask) return { decision: "deny", reason: "Denied: nobody could approve this request." };
  try {
    return await input.ask({
      toolCallId: input.toolCallId,
      subject: input.subject,
      currentMode: input.baseMode as SandboxMode,
      targetMode,
      justification,
      ...(input.signal ? { signal: input.signal } : {}),
    });
  } catch (error) {
    return {
      decision: "deny",
      reason: `Denied: nobody could approve this request (${error instanceof Error ? error.message : String(error)}).`,
    };
  }
}

export function escalationDenialReport(mode: SandboxMode, text: string): SandboxCallReport {
  return { mode, denied: true, enforcement: "none", failure: null, note: text };
}

export const SANDBOX_ESCALATION_TOOL_NOTE = ` A call that needs more than the session's mode allows can ask for one call only: pass sandbox_permissions ("workspace-write" or "full-access") together with a justification, and the user approves it for this call alone — nothing is remembered for the next one. Never pass one without the other.`;

export const SANDBOX_ESCALATION_PARAMETERS = {
  sandbox_permissions: Type.Optional(
    Type.String({
      description:
        'Wider sandbox mode to use for this one call only: "workspace-write" (write this project) or "full-access" (write anywhere). Ask for it only when the call genuinely needs it, and always together with justification. The user approves it once; the next call is back to the session\'s mode. A mode equal to or weaker than the session\'s own runs without asking.',
    }),
  ),
  justification: Type.Optional(
    Type.String({
      description:
        "Why this call needs the wider sandbox mode, in one sentence the user can judge. Required whenever sandbox_permissions is passed; an empty reason is a parameter error and the call does not run.",
    }),
  ),
};

export function withEscalationParameters<T extends object>(parameters: T): T {
  const { properties, ...rest } = parameters as { properties?: Record<string, unknown> };
  return {
    ...rest,
    properties: { ...(properties ?? {}), ...SANDBOX_ESCALATION_PARAMETERS },
  } as T;
}
