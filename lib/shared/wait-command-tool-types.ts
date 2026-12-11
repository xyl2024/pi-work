export const WAIT_COMMAND_TOOL_NAME = "wait_command";

export const WAIT_COMMAND_DEFAULT_TIMEOUT_SECONDS = 600;
export const WAIT_COMMAND_MAX_TIMEOUT_SECONDS = 3_600;

export const BACKGROUND_COMMAND_STATUSES = ["running", "exited", "cancelled"] as const;

export type BackgroundCommandStatus = (typeof BACKGROUND_COMMAND_STATUSES)[number];

export interface WaitCommandDetails {
  jobId: string;
  status: BackgroundCommandStatus;
  exitCode: number | null;
  elapsedMs: number;
}

export type TranslateStatus = (key: string, params?: Record<string, string | number>) => string;

const PLACEHOLDER = /\{(\w+)\}/g;

function fillPlaceholder(key: string, params?: Record<string, string | number>): string {
  if (!params) return key;
  return key.replace(PLACEHOLDER, (_match, name: string) => String(params[name] ?? ""));
}

export function waitCommandStatusText(
  status: BackgroundCommandStatus,
  exitCode: number | null,
  translate: TranslateStatus = fillPlaceholder,
): string {
  switch (status) {
    case "running":
      return translate("Still running");
    case "cancelled":
      return exitCode === null
        ? translate("Cancelled")
        : translate("Cancelled (exit code {code})", { code: exitCode });
    case "exited":
      return exitCode === null ? translate("Exited") : translate("Exited with code {code}", { code: exitCode });
  }
}
