import { SessionManager } from "@earendil-works/pi-coding-agent";
import { getRpcSession, startRpcSession } from "./rpc-manager";
import { resolveSessionPath } from "./session-reader";
import { openSubagentChildSession } from "./subagent-tasks";
import { resolveSessionPermission } from "./session-permission-visibility";
import { createLogger } from "./logger";
import type { SessionRuntime } from "../shared/session-runtime";

const log = createLogger("session-runtime-open");

export async function openSessionForRuntime(
  sessionId: string,
  options: { assistant?: boolean } = {},
): Promise<SessionRuntime | null> {
  const live = getRpcSession(sessionId);
  if (live?.isAlive()) return live;

  const child = await openSubagentChildSession(sessionId);
  if (child) {
    log.info("reopened subagent session", { sessionId });
    return child;
  }

  const filePath = await resolveSessionPath(sessionId);
  if (!filePath) return null;
  const cwd = SessionManager.open(filePath).getHeader()?.cwd ?? process.cwd();
  const permission = resolveSessionPermission(sessionId);
  const assistant = options.assistant === true;
  const { session } = await startRpcSession(
    sessionId,
    filePath,
    cwd,
    undefined,
    permission.background ? "scheduled" : "user",
    {
      ...(permission.background ? { permissionMode: permission.permissionMode } : {}),
      ...(assistant ? { assistant: true } : {}),
    },
  );
  log.info("started session", {
    sessionId,
    cwd,
    background: permission.background,
    permissionMode: permission.permissionMode,
    assistant,
  });
  return session;
}
