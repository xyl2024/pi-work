export type ApprovalScope = "once" | "session";

export const SESSION_PERMISSION_DECISIONS = ["allowed_once", "allowed_session", "rejected"] as const;

export type SessionPermissionDecision = (typeof SESSION_PERMISSION_DECISIONS)[number];

export const PERMISSION_DECISIONS = [
  ...SESSION_PERMISSION_DECISIONS,
  "cancelled",
  "unavailable",
] as const;

export type PermissionDecision = (typeof PERMISSION_DECISIONS)[number];

export function isSessionPermissionDecision(
  value: unknown,
): value is SessionPermissionDecision {
  return (
    typeof value === "string" && (SESSION_PERMISSION_DECISIONS as readonly string[]).includes(value)
  );
}

export function isPermissionDecision(value: unknown): value is PermissionDecision {
  return typeof value === "string" && (PERMISSION_DECISIONS as readonly string[]).includes(value);
}
