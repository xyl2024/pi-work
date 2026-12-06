export const LOOPBACK_HOST = "127.0.0.1";

export function authDisabledRequested(env: Record<string, string | undefined>): boolean {
  return ["1", "true", "yes", "on"].includes(env.PI_WORK_AUTH_DISABLED?.trim().toLowerCase() ?? "");
}

export interface TrustBoundaryInput {
  authDisabled?: boolean;
  credentials: { username: string; password: string };
}

export interface TrustBoundary {
  authDisabled: boolean;
  loginEnabled: boolean;
  sessionKeyMaterial: string | null;
}

export function trustBoundary({
  credentials,
  authDisabled = false,
}: TrustBoundaryInput): TrustBoundary {
  return {
    authDisabled,
    loginEnabled: !authDisabled,
    sessionKeyMaterial: authDisabled ? null : `pi-work-auth:${credentials.username}:${credentials.password}`,
  };
}

export interface TerminalHostInput {
  env: Record<string, string | undefined>;
}

export function resolveTerminalHost({ env }: TerminalHostInput): string {
  return env.PI_WORK_TERMINAL_HOST?.trim() || LOOPBACK_HOST;
}
