export const SANDBOX_MODES = ["read-only", "workspace-write", "full-access"] as const;

export type SandboxMode = (typeof SANDBOX_MODES)[number];

export const APPROVAL_POLICIES = ["ask", "never"] as const;

export type SandboxEnforcement = "full" | "partial" | "none";

export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export interface SandboxRoots {
  writable?: readonly string[];
  readOnly?: readonly string[];
}

export interface SandboxPolicy {
  mode: SandboxMode;
  approval: ApprovalPolicy;
  roots?: SandboxRoots;
}

export interface SessionSandboxState {
  policy: SandboxPolicy;
  background: boolean;
}

export const DEFAULT_SANDBOX_MODE: SandboxMode = "workspace-write";

export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = "ask";

export const DEFAULT_SANDBOX_POLICY: SandboxPolicy = {
  mode: DEFAULT_SANDBOX_MODE,
  approval: DEFAULT_APPROVAL_POLICY,
};

export const LEGACY_PERMISSION_MODES = ["confirm", "full_access", "auto_deny"] as const;

export type LegacyPermissionMode = (typeof LEGACY_PERMISSION_MODES)[number];

const LEGACY_POLICIES: Record<LegacyPermissionMode, SandboxPolicy> = {
  confirm: { mode: "workspace-write", approval: "ask" },
  full_access: { mode: "full-access", approval: "never" },
  auto_deny: { mode: "workspace-write", approval: "ask" },
};

export function isSandboxMode(value: unknown): value is SandboxMode {
  return typeof value === "string" && (SANDBOX_MODES as readonly string[]).includes(value);
}

export function isApprovalPolicy(value: unknown): value is ApprovalPolicy {
  return typeof value === "string" && (APPROVAL_POLICIES as readonly string[]).includes(value);
}

export function isSandboxPolicy(value: unknown): value is SandboxPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as { mode?: unknown; approval?: unknown };
  return isSandboxMode(candidate.mode) && isApprovalPolicy(candidate.approval);
}

export function isLegacyPermissionMode(value: unknown): value is LegacyPermissionMode {
  return (
    typeof value === "string" && (LEGACY_PERMISSION_MODES as readonly string[]).includes(value)
  );
}

function legacyPolicy(value: unknown): SandboxPolicy | null {
  return isLegacyPermissionMode(value) ? { ...LEGACY_POLICIES[value] } : null;
}

export function parseSandboxPolicyInput(value: unknown): SandboxPolicy | null {
  if (isSandboxPolicy(value)) return { mode: value.mode, approval: value.approval };
  const direct = legacyPolicy(value);
  if (direct) return { ...direct };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const nested = legacyPolicy((value as { mode?: unknown }).mode);
    if (nested) return { ...nested };
  }
  return null;
}

export function parseSandboxPolicy(value: unknown): SandboxPolicy {
  return parseSandboxPolicyInput(value) ?? { ...DEFAULT_SANDBOX_POLICY };
}

export const SANDBOX_POLICY_FIELD_SHAPE = `{ mode: one of ${SANDBOX_MODES.join(", ")}; approval: one of ${APPROVAL_POLICIES.join(", ")} }`;

function readSandboxPolicyField(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as { sandboxPolicy?: unknown; permissionMode?: unknown };
  return record.sandboxPolicy ?? record.permissionMode;
}

export type SandboxPolicyFieldRead =
  | { kind: "absent" }
  | { kind: "ok"; policy: SandboxPolicy }
  | { kind: "invalid" };

export const SANDBOX_POLICY_FIELD_ERROR = `sandboxPolicy must be ${SANDBOX_POLICY_FIELD_SHAPE}`;

export function readSandboxPolicyChoice(raw: unknown): SandboxPolicyFieldRead {
  const field = readSandboxPolicyField(raw);
  if (field === undefined || field === null) return { kind: "absent" };
  const policy = parseSandboxPolicyInput(field);
  return policy ? { kind: "ok", policy } : { kind: "invalid" };
}

export function parseStoredSandboxPolicy(raw: string | null | undefined): SandboxPolicy {
  if (!raw) return { ...DEFAULT_SANDBOX_POLICY };
  try {
    return parseSandboxPolicy(JSON.parse(raw));
  } catch {
    return parseSandboxPolicy(raw);
  }
}

export function sameSandboxPolicy(a: SandboxPolicy, b: SandboxPolicy): boolean {
  return a.mode === b.mode && a.approval === b.approval;
}

export const SANDBOX_MODE_LABEL: Record<SandboxMode, string> = {
  "read-only": "Read-only",
  "workspace-write": "Write this project",
  "full-access": "Full access",
};

export function nextSandboxMode(mode: SandboxMode): SandboxMode {
  const index = SANDBOX_MODES.indexOf(mode);
  return SANDBOX_MODES[(index + 1) % SANDBOX_MODES.length];
}

export type SandboxBadgeKind = "read-only" | "full-access";

export function sandboxBadgeDescription(badge: SandboxBadgeKind): string {
  return badge === "full-access"
    ? "This session can write anywhere."
    : "This session can read but not write.";
}

export function sandboxBadgeOf(policy: SandboxPolicy): SandboxBadgeKind | null {
  if (policy.mode === "full-access") return "full-access";
  if (policy.mode === "read-only") return "read-only";
  return null;
}
