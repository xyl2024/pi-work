import type { SessionInfo } from "./types";

const EMPTY_SESSION_INFO = {
  path: "",
  name: "",
  created: "",
  modified: "",
  messageCount: 0,
  firstMessage: "",
  running: false,
} as const;

export function sessionInfoOf(
  id: string,
  cwd: string,
  patch: Partial<SessionInfo> = {},
): SessionInfo {
  return { ...EMPTY_SESSION_INFO, id, cwd, ...patch };
}
