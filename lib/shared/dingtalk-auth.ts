export type DingTalkAuthPhase = "not-installed" | "signed-out" | "signed-in" | "unreadable";

export const DINGTALK_AUTH_PHASES: readonly DingTalkAuthPhase[] = [
  "not-installed",
  "signed-out",
  "signed-in",
  "unreadable",
];

export type DingTalkTokenState = "valid" | "expired";

export const DINGTALK_TOKEN_STATES: readonly DingTalkTokenState[] = ["valid", "expired"];

export const DINGTALK_DWS_INSTALL_COMMAND =
  "curl -fsSL https://raw.githubusercontent.com/DingTalk-Real-AI/dingtalk-workspace-cli/main/scripts/install.sh | sh";

export const DINGTALK_DWS_MIN_VERSION = "0.2.14";

export const DINGTALK_ACTION_ERROR_CODES = [
  "dws_failed",
  "profile_id_required",
  "invalid_json",
  "invalid_session",
  "expired",
] as const;

export type DingTalkActionErrorCode = (typeof DINGTALK_ACTION_ERROR_CODES)[number];

export const DINGTALK_ACTION_ERROR_FALLBACK = "dingtalk.actionFailed";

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

export interface DingTalkDwsVersion {
  current: string | null;
  required: string;
  outdated: boolean;
}

export interface DingTalkAuthStatus {
  phase: DingTalkAuthPhase;
  account: DingTalkAccount | null;
  reason: string | null;
  detail: string | null;
  version: DingTalkDwsVersion;
}

export interface DingTalkAuthSnapshot extends DingTalkAuthStatus {
  tokenExpired: boolean;
}

export interface DingTalkProfile {
  id: string;
  corpName: string | null;
  userName: string | null;
  current: boolean;
}

export interface DingTalkProfileList {
  profiles: DingTalkProfile[];
  currentId: string | null;
}

export interface DingTalkProfileOverview extends DingTalkProfileList {
  error: string | null;
}

const PHASE_LABEL_KEYS: Record<DingTalkAuthPhase, string> = {
  "not-installed": "dws is not installed on this machine",
  "signed-out": "Not signed in to DingTalk",
  "signed-in": "Signed in to DingTalk",
  unreadable: "Could not read the dws login state",
};

const TOKEN_LABEL_KEYS: Record<DingTalkTokenState, string> = {
  valid: "DingTalk token is valid",
  expired: "DingTalk token expired, sign in again to refresh it",
};

const VERSION_PATTERN = /(?:^|[^\d.])v?(\d+)\.(\d+)\.(\d+)/;

const ACTION_ERROR_KEYS: Record<DingTalkActionErrorCode, string> = {
  dws_failed: "dingtalk.dwsFailed",
  profile_id_required: "dingtalk.profileIdRequired",
  invalid_json: "dingtalk.invalidRequest",
  invalid_session: "dingtalk.loginSessionGone",
  expired: "dingtalk.loginSessionGone",
};

export function dingtalkAuthLabelKey(phase: DingTalkAuthPhase): string {
  return PHASE_LABEL_KEYS[phase];
}

export function dingtalkTokenLabelKey(state: DingTalkTokenState): string {
  return TOKEN_LABEL_KEYS[state];
}

export function dingtalkActionErrorKey(code: string): string {
  const known = (ACTION_ERROR_KEYS as Record<string, string | undefined>)[code];
  return known ?? DINGTALK_ACTION_ERROR_FALLBACK;
}

export function normalizeDingTalkAuth(
  output: DingTalkDwsOutput | null,
  versionOutput: DingTalkDwsOutput | null = null,
): DingTalkAuthStatus {
  const version = normalizeDingTalkDwsVersion(versionOutput);
  if (output === null || output.notFound) {
    return { phase: "not-installed", account: null, reason: null, detail: null, version };
  }
  const detail = describeOutput(output);
  if (output.exitCode !== 0) return unreadable(detail, null, version);
  const payload = parseAuthJson(output.stdout);
  if (payload === null) return unreadable(detail, null, version);
  if (!readFlag(payload, "authenticated")) {
    const reason = readText(payload, "reason");
    if (reason !== null) return unreadable(detail, reason, version);
    return { phase: "signed-out", account: null, reason: null, detail: null, version };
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
    version,
  };
}

export function withDingTalkTokenState(
  status: DingTalkAuthStatus,
  now: number,
): DingTalkAuthSnapshot {
  return {
    ...status,
    tokenExpired:
      status.account !== null && selectDingTalkTokenState(status.account, now) === "expired",
  };
}

export function selectDingTalkTokenState(
  account: DingTalkAccount,
  now: number,
): DingTalkTokenState {
  const expiresAt = account.expiresAt === null ? Number.NaN : Date.parse(account.expiresAt);
  if (!Number.isNaN(expiresAt)) return expiresAt <= now ? "expired" : "valid";
  return !account.tokenValid && account.refreshTokenValid ? "expired" : "valid";
}

export function normalizeDingTalkDwsVersion(output: DingTalkDwsOutput | null): DingTalkDwsVersion {
  const current = readVersion(output);
  return {
    current,
    required: DINGTALK_DWS_MIN_VERSION,
    outdated: isDingTalkVersionOutdated(current),
  };
}

export function isDingTalkVersionOutdated(current: string | null): boolean {
  if (current === null) return false;
  return compareDingTalkVersions(current, DINGTALK_DWS_MIN_VERSION) < 0;
}

export function compareDingTalkVersions(left: string, right: string): number {
  const leftParts = parseVersionNumber(left);
  const rightParts = parseVersionNumber(right);
  if (leftParts === null || rightParts === null) return 0;
  for (let index = 0; index < leftParts.length; index += 1) {
    const delta = leftParts[index] - rightParts[index];
    if (delta !== 0) return delta;
  }
  return 0;
}

export function parseDingTalkDwsVersion(text: string): string | null {
  const parts = parseVersionNumber(text);
  return parts === null ? null : parts.join(".");
}

function readVersion(output: DingTalkDwsOutput | null): string | null {
  if (output === null || output.notFound || output.exitCode !== 0) return null;
  return parseDingTalkDwsVersion(`${output.stdout}\n${output.stderr}`);
}

function parseVersionNumber(text: string): [number, number, number] | null {
  const match = VERSION_PATTERN.exec(text);
  if (match === null) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function unreadableDingTalkStatus(detail: string): DingTalkAuthSnapshot {
  return withDingTalkTokenState(
    {
      phase: "unreadable",
      account: null,
      reason: null,
      detail,
      version: normalizeDingTalkDwsVersion(null),
    },
    0,
  );
}

export function normalizeDingTalkProfiles(output: DingTalkDwsOutput): DingTalkProfileList | null {
  if (output.notFound || output.exitCode !== 0) return null;
  const payload = parseDingTalkJson(output.stdout);
  const rows = profileRows(payload);
  if (rows === null) return null;
  const profiles = rows.flatMap((row) => {
    const id = readText(row, "id");
    if (id === null) return [];
    return [
      {
        id,
        corpName: readText(row, "corp_name"),
        userName: readText(row, "user_name"),
        current: readFlag(row, "current"),
      },
    ];
  });
  return { profiles, currentId: readCurrentProfileId(payload, profiles) };
}

export function dingtalkProfileLabel(profile: DingTalkProfile): string {
  const label = [profile.corpName, profile.userName].filter((part) => part !== null).join(" · ");
  return label === "" ? profile.id : label;
}

export function describeDingTalkDwsFailure(output: DingTalkDwsOutput): string {
  return describeOutput(output);
}

function profileRows(payload: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(payload)) return records(payload);
  if (!isRecord(payload)) return null;
  const rows = payload.profiles;
  return Array.isArray(rows) ? records(rows) : null;
}

function records(values: unknown[]): Record<string, unknown>[] {
  return values.filter(isRecord);
}

function readCurrentProfileId(
  payload: unknown,
  profiles: readonly DingTalkProfile[],
): string | null {
  const named = isRecord(payload)
    ? (readText(payload, "current") ?? readText(payload, "current_profile"))
    : null;
  if (named !== null) return named;
  return profiles.find((profile) => profile.current)?.id ?? null;
}

function parseDingTalkJson(stdout: string): unknown {
  const trimmed = stdout.trim();
  if (trimmed === "") return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

function unreadable(detail: string, reason: string | null, version: DingTalkDwsVersion): DingTalkAuthStatus {
  return { phase: "unreadable", account: null, reason, detail, version };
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
