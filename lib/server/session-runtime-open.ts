import { SessionManager } from "@earendil-works/pi-coding-agent";
import { getRpcSession, startRpcSession, type StartRpcSessionOptions } from "./rpc-manager";
import { resolveSessionPath } from "./session-reader";
import { openSubagentChildSession } from "./subagent-tasks";
import { resolveSessionPermission } from "./session-permission-visibility";
import { getRegistry } from "./session-registry";
import { createAgentHostRuntime } from "./agent-host/runtime";
import { resolveAgentRuntimeMode, type AgentRuntimeMode } from "./agent-host/mode";
import { createLogger } from "./logger";
import type { SessionRuntime } from "../shared/session-runtime";
import type { ToolSelection } from "../shared/types";
import type { AgentHostOpenSessionRequest, AgentHostSessionSource } from "../shared/agent-host-protocol";

const log = createLogger("session-runtime-open");

export { resolveAgentRuntimeMode, type AgentRuntimeMode };

export interface StartSessionRuntimeInput {
  sessionId: string;
  sessionFile: string;
  cwd: string;
  toolNames?: ToolSelection;
  source?: AgentHostSessionSource;
  options?: StartRpcSessionOptions;
}

export interface StartedSessionRuntime {
  runtime: SessionRuntime;
  realSessionId: string;
}

export async function startSessionRuntime(
  input: StartSessionRuntimeInput,
): Promise<StartedSessionRuntime> {
  const source = input.source ?? "user";
  if (resolveAgentRuntimeMode() === "in-process") {
    const started = await startRpcSession(
      input.sessionId,
      input.sessionFile,
      input.cwd,
      input.toolNames,
      source,
      input.options ?? {},
    );
    return { runtime: started.session, realSessionId: started.realSessionId };
  }

  const request: AgentHostOpenSessionRequest = {
    sessionId: input.sessionId,
    sessionFile: input.sessionFile === "" ? null : input.sessionFile,
    cwd: input.cwd,
    ...(input.toolNames !== undefined ? { toolNames: input.toolNames } : {}),
    source,
    ...(input.options ? { options: input.options } : {}),
  };
  const runtime = createAgentHostRuntime({ request });
  const snapshot = await runtime.ready();
  const registry = getRegistry();
  registry.set(input.sessionId, runtime);
  runtime.onDestroy(() => {
    registry.delete(input.sessionId);
  });
  log.info("started session in the agent host", {
    sessionId: input.sessionId,
    realSessionId: snapshot.realSessionId,
    cwd: input.cwd,
    source,
  });
  return { runtime, realSessionId: snapshot.realSessionId };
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

  const started = await startSessionRuntime({
    sessionId,
    sessionFile: filePath,
    cwd,
    source,
    options: sessionOptions,
  });

  if (resolveAgentRuntimeMode() === "in-process") {
    log.info("started session", {
      sessionId,
      cwd,
      background: permission.background,
      permissionMode: permission.permissionMode,
      assistant,
    });
  }
  return started.runtime;
}
