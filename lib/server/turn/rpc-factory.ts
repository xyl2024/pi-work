import { runTurn, type AcquiredTurnSession, type TurnResult } from "./orchestrate";
import { acquireReusedSession } from "./reuse";
import { getRpcSession } from "../session-registry";
import { resolveSessionPath } from "../sessions/paths";
import { readSessionHeader } from "../sessions/header";
import { startSessionRuntime } from "../session-runtime-open";
import type { ToolSelection } from "../../shared/types";
import type { MessageOrigin } from "../../shared/message-origin";
import type { SandboxPolicy } from "../../shared/sandbox-policy";
import type { ExecutionOwnership } from "../../shared/session-runtime";

type RpcSessionSource = "scheduled" | "user" | "subagent" | "h5" | "dreaming" | "channel";

type RpcThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type RunTurnRpcSpec = Omit<Parameters<typeof runTurn>[0], "source" | "toolNames" | "thinkingLevel"> & {
  source?: RpcSessionSource;
  toolNames?: ToolSelection;
  thinkingLevel?: RpcThinkingLevel;
  origin?: MessageOrigin;
};

export async function runTurnRpcSession(spec: RunTurnRpcSpec): Promise<TurnResult> {
  return await runTurn(
    {
      cwd: spec.cwd,
      prompt: spec.prompt,
      ...(spec.timeoutMs !== undefined ? { timeoutMs: spec.timeoutMs } : {}),
      ...(spec.model ? { model: spec.model } : {}),
      ...(spec.thinkingLevel !== undefined ? { thinkingLevel: spec.thinkingLevel } : {}),
      ...(spec.toolNames !== undefined ? { toolNames: spec.toolNames } : {}),
      ...(spec.source ? { source: spec.source } : {}),
      ...(spec.purpose ? { purpose: spec.purpose } : {}),
      ...(spec.origin ? { origin: spec.origin } : {}),
      ...(spec.session ? { session: spec.session } : {}),
      ...(spec.sandboxPolicy ? { sandboxPolicy: spec.sandboxPolicy } : {}),
      ...(spec.applyExecutionOnReuse ? { applyExecutionOnReuse: true } : {}),
      ...(spec.executionOwnership ? { executionOwnership: spec.executionOwnership } : {}),
      ...(spec.channelId ? { channelId: spec.channelId } : {}),
      ...(spec.abortSources ? { abortSources: spec.abortSources } : {}),
      ...(spec.confirmStop ? { confirmStop: true } : {}),
      ...(spec.onSession ? { onSession: spec.onSession } : {}),
    },
    async (cwd, toolNames, source, policy, sandboxPolicy, executionOwnership, channelId) => {
      if (policy.kind === "reuse") {
        return await acquireReusedSession(policy.sessionId, {
          getLiveSession: (sessionId) => {
            const session = getRpcSession(sessionId);
            return session?.isAlive() ? session : undefined;
          },
          findSessionFile: (sessionId) => resolveSessionPath(sessionId),
          readSessionCwd: (sessionFile) => readSessionHeader(sessionFile)?.cwd ?? process.cwd(),
          reopenSession: (sessionId, sessionFile, sessionCwd) =>
            startExistingSession(
              sessionId,
              sessionFile,
              sessionCwd,
              toolNames,
              source as RpcSessionSource,
              sandboxPolicy,
              executionOwnership,
            ),
        });
      }

      const tempKey = `__turn__${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const started = await startSessionRuntime({
        sessionId: tempKey,
        sessionFile: "",
        cwd,
        ...(toolNames !== undefined ? { toolNames } : {}),
        source: source as RpcSessionSource,
        ...(sandboxPolicy || executionOwnership || channelId
          ? {
              options: {
                ...(sandboxPolicy ? { sandboxPolicy } : {}),
                ...(executionOwnership ? { executionOwnership } : {}),
                ...(channelId ? { channelId } : {}),
              },
            }
          : {}),
      });
      return { session: started.runtime, sessionId: tempKey, realSessionId: started.realSessionId };
    },
  );
}

async function startExistingSession(
  sessionId: string,
  sessionFile: string,
  cwd: string,
  toolNames: ToolSelection | undefined,
  source: RpcSessionSource,
  sandboxPolicy?: SandboxPolicy,
  executionOwnership?: ExecutionOwnership,
): Promise<AcquiredTurnSession> {
  const started = await startSessionRuntime({
    sessionId,
    sessionFile,
    cwd,
    ...(toolNames !== undefined ? { toolNames } : {}),
    source,
    ...(sandboxPolicy || executionOwnership
      ? {
          options: {
            ...(sandboxPolicy ? { sandboxPolicy } : {}),
            ...(executionOwnership ? { executionOwnership } : {}),
          },
        }
      : {}),
  });
  return { session: started.runtime, sessionId, realSessionId: started.realSessionId };
}
