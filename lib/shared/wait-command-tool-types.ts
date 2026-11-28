export const WAIT_COMMAND_TOOL_NAME = "wait_command";

export const WAIT_COMMAND_DEFAULT_WAIT_MS = 900_000;
export const WAIT_COMMAND_MAX_WAIT_MS = 3_600_000;

export type BackgroundCommandStatus = "running" | "exited" | "cancelled";

export interface WaitCommandDetails {
  jobId: string;
  status: BackgroundCommandStatus;
  exitCode: number | null;
}
