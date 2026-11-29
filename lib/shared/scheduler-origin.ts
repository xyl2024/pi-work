export type TaskOrigin =
  | { kind: "ui" }
  | { kind: "agent"; sessionId: string | null };

const AGENT_PREFIX = "agent:";
const SHORT_ID_LENGTH = 8;

export function taskOrigin(source: string | null | undefined): TaskOrigin {
  const raw = source?.trim() ?? "";
  if (!raw.startsWith(AGENT_PREFIX)) return { kind: "ui" };
  const sessionId = raw.slice(AGENT_PREFIX.length).trim();
  return { kind: "agent", sessionId: sessionId.length > 0 ? sessionId : null };
}

export function sessionShortId(sessionId: string): string {
  return sessionId.length > SHORT_ID_LENGTH ? sessionId.slice(0, SHORT_ID_LENGTH) : sessionId;
}
