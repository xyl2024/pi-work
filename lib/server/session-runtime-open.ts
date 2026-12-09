import { getRpcSession } from "./session-registry";
import { resolveSessionPath } from "./sessions/paths";
import { readSessionHeader } from "./sessions/header";
import { resolveSessionSandboxPolicy } from "./session-permission-visibility";
import { createAgentHostRuntime } from "./agent-host/runtime";
import { adoptHostedRuntime } from "./agent-host/recovery";
import { resolveAgentRuntimeMode, type AgentRuntimeMode } from "./agent-host/mode";
import { createLogger } from "./logger";
import type { SessionRuntime } from "../shared/session-runtime";
import type { ToolSelection } from "../shared/types";
import type { StartRpcSessionOptions } from "./rpc-manager";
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
    const { startRpcSession } = await import("./rpc-manager");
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
  let snapshot;
  try {
    snapshot = await runtime.ready();
  } catch (error) {
    runtime.destroy();
    throw error;
  }
  adoptHostedRuntime(snapshot.realSessionId || input.sessionId, runtime);
  log.info("started session in the agent host", {
    sessionId: input.sessionId,
    hostSessionId: snapshot.sessionId,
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

  const { openSubagentChildSession } = await import("./subagent-tasks");
  const child = await openSubagentChildSession(sessionId);
  if (child) {
    log.info("reopened subagent session", { sessionId });
    return child;
  }

  const filePath = await resolveSessionPath(sessionId);
  if (!filePath) return null;
  const header = readSessionHeader(filePath);
  const cwd = header?.cwd ?? process.cwd();
  const assistant = options.assistant === true;
  if (header?.source === "channel") {
    const started = await startSessionRuntime({
      sessionId,
      sessionFile: filePath,
      cwd,
      source: "channel",
      options: { executionOwnership: "caller", ...(assistant ? { assistant: true } : {}) },
    });
    return started.runtime;
  }
  const sandbox = resolveSessionSandboxPolicy(sessionId);
  const source = sandbox.background ? "scheduled" : "user";
  const sessionOptions = {
    sandboxPolicy: sandbox.policy,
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
      background: sandbox.background,
      sandboxMode: sandbox.policy.mode,
      assistant,
    });
  }
  return started.runtime;
}
