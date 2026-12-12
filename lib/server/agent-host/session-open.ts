import type { SessionRuntime } from "../../shared/session-runtime";
import type { AgentHostOpenSessionRequest } from "../../shared/agent-host-protocol";
import type { StartRpcSessionOptions } from "../rpc-manager";
import type { AgentHostOpenedSession } from "./host";

export interface HostSessionOpenDeps {
  ensureAuditDatabases(): void;
  openSubagentChildSession(sessionId: string): Promise<SessionRuntime | null>;
  startRpcSession(
    sessionId: string,
    sessionFile: string,
    cwd: string,
    toolNames: AgentHostOpenSessionRequest["toolNames"],
    source: NonNullable<AgentHostOpenSessionRequest["source"]>,
    options: StartRpcSessionOptions,
  ): Promise<{ session: SessionRuntime; realSessionId: string }>;
}

export function createHostSessionOpener(
  deps: HostSessionOpenDeps,
): (request: AgentHostOpenSessionRequest) => Promise<AgentHostOpenedSession> {
  return async (request) => {
    deps.ensureAuditDatabases();
    const child = await deps.openSubagentChildSession(request.sessionId);
    if (child) return { runtime: child, realSessionId: request.sessionId };
    const started = await deps.startRpcSession(
      request.sessionId,
      request.sessionFile ?? "",
      request.cwd,
      request.toolNames,
      request.source ?? "user",
      (request.options ?? {}) as StartRpcSessionOptions,
    );
    return { runtime: started.session, realSessionId: started.realSessionId };
  };
}
