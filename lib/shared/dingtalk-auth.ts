export type DingTalkAuthPhase = "not-installed" | "signed-out" | "signed-in" | "unreadable";

export const DINGTALK_AUTH_PHASES: readonly DingTalkAuthPhase[] = [
  "not-installed",
  "signed-out",
  "signed-in",
  "unreadable",
];

export const DINGTALK_DWS_INSTALL_COMMAND =
  "curl -fsSL https://raw.githubusercontent.com/DingTalk-Real-AI/dingtalk-workspace-cli/main/scripts/install.sh | sh";

export interface DingTalkDwsOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  notFound: boolean;
}

export interface DingTalkAccount {
  corpName: string | null;
  userName: string | null;
  expiresAt: string | null;
  tokenValid: boolean;
  refreshTokenValid: boolean;
}

export interface DingTalkAuthStatus {
  phase: DingTalkAuthPhase;
  account: DingTalkAccount | null;
  reason: string | null;
  detail: string | null;
}

const PHASE_LABEL_KEYS: Record<DingTalkAuthPhase, string> = {
  "not-installed": "dws is not installed on this machine",
  "signed-out": "Not signed in to DingTalk",
  "signed-in": "Signed in to DingTalk",
  unreadable: "Could not read the dws login state",
};

export function dingtalkAuthLabelKey(phase: DingTalkAuthPhase): string {
  return PHASE_LABEL_KEYS[phase];
}

export function normalizeDingTalkAuth(output: DingTalkDwsOutput | null): DingTalkAuthStatus {
  if (output === null || output.notFound) {
    return { phase: "not-installed", account: null, reason: null, detail: null };
  }
  const detail = describeOutput(output);
  if (output.exitCode !== 0) return unreadable(detail, null);
  const payload = parseAuthJson(output.stdout);
  if (payload === null) return unreadable(detail, null);
  const reason = readText(payload, "reason");
  if (reason !== null) return unreadable(detail, reason);
  if (!readFlag(payload, "authenticated")) {
    return { phase: "signed-out", account: null, reason: null, detail: null };
  }
  return {
    phase: "signed-in",
    account: {
      corpName: readText(payload, "corp_name"),
      userName: readText(payload, "user_name"),
      expiresAt: readText(payload, "expires_at"),
      tokenValid: readFlag(payload, "token_valid"),
      refreshTokenValid: readFlag(payload, "refresh_token_valid"),
    },
    reason: null,
    detail: null,
  };
}

function unreadable(detail: string, reason: string | null): DingTalkAuthStatus {
  return { phase: "unreadable", account: null, reason, detail };
}

function describeOutput(output: DingTalkDwsOutput): string {
  const code = output.exitCode === null ? "unknown" : String(output.exitCode);
  const raw = output.stderr.trim() || output.stdout.trim();
  return raw === "" ? `dws exited with ${code}` : `dws exited with ${code}: ${raw}`;
}

function parseAuthJson(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (trimmed === "") return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function readFlag(payload: Record<string, unknown>, key: string): boolean {
  return payload[key] === true;
}
