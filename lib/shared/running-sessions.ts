import { sessionDisplayTitle } from "./session-title";
import type { SessionInfo } from "./types";

export interface RunningSessionRef {
  id: string;
  running: boolean;
}

export interface ActiveSessionRow {
  id: string;
  title: string;
  cwd: string;
}

export interface RunningSessionsPayload {
  sessions: RunningSessionRef[];
  active: ActiveSessionRow[];
}

export function runningSessionsPayload(
  refs: readonly RunningSessionRef[],
  sessions: readonly SessionInfo[],
): RunningSessionsPayload {
  const byId = new Map(sessions.map((session) => [session.id, session] as const));
  const active = refs
    .filter((ref) => ref.running)
    .map((ref) => {
      const session = byId.get(ref.id);
      return {
        id: ref.id,
        title: sessionDisplayTitle(session ?? { id: ref.id }),
        cwd: session?.cwd ?? "",
      };
    });
  return { sessions: [...refs], active };
}
