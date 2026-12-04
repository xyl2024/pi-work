import { SessionManager } from "@earendil-works/pi-coding-agent";
import { getRpcSession, startRpcSession } from "./rpc-manager";
import { resolveSessionPath } from "./session-reader";
import { openSubagentChildSession } from "./subagent-tasks";
import { resolveSessionPermission } from "./session-permission-visibility";
import { getRegistry } from "./session-registry";
import { createAgentHostRuntime } from "./agent-host/runtime";
import { createLogger } from "./logger";
import type { SessionRuntime } from "../shared/session-runtime";
import type { AgentHostOpenSessionRequest } from "../shared/agent-host-protocol";

const log = createLogger("session-runtime-open");

export type AgentRuntimeMode = "in-process" | "host";

export function resolveAgentRuntimeMode(env: Record<string, string | undefined> = process.env): AgentRuntimeMode {
  return env.PI_WORK_AGENT_IN_PROCESS === "1" ? "in-process" : "host";
}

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
  const source = permission.background ? "scheduled" : "user";
  const sessionOptions = {
    ...(permission.background ? { permissionMode: permission.permissionMode } : {}),
    ...(assistant ? { assistant: true } : {}),
  };

  if (resolveAgentRuntimeMode() === "host") {
    const request: AgentHostOpenSessionRequest = {
      sessionId,
      sessionFile: filePath,
      cwd,
      source,
      options: sessionOptions,
    };
    const runtime = createAgentHostRuntime({ request });
    const snapshot = await runtime.ready();
    const registry = getRegistry();
    registry.set(sessionId, runtime);
    runtime.onDestroy(() => {
      registry.delete(sessionId);
    });
    log.info("started session in the agent host", {
      sessionId,
      hostSessionId: snapshot.sessionId,
      cwd,
      source,
    });
    return runtime;
  }

  const { session } = await startRpcSession(sessionId, filePath, cwd, undefined, source, sessionOptions);
  log.info("started session", {
    sessionId,
    cwd,
    background: permission.background,
    permissionMode: permission.permissionMode,
    assistant,
  });
  return session;
}
