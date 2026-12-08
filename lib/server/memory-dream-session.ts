import { join } from "node:path";
import { resolveAgentDir } from "./agent-dir";
import { summarizeSessions } from "./token-audit-store";
import { runTurnRpcSession } from "./turn/rpc-factory";
import type { MemoryDreamSessionLauncher } from "./memory-dreams";

export function memoryDreamSessionDirs(): string[] {
  return [join(resolveAgentDir(), "sessions")];
}

export function createMemoryDreamSessionLauncher(): MemoryDreamSessionLauncher {
  return async (request) => {
    let sessionId: string | null = null;
    const result = await runTurnRpcSession({
      cwd: request.workDir,
      prompt: request.prompt,
      source: "dreaming",
      origin: { kind: "memory-dream", runId: request.runId },
      sandboxPolicy: request.sandboxPolicy,
      toolNames: "all",
      timeoutMs: request.timeoutMs,
      onSession: ({ realSessionId }) => {
        sessionId = realSessionId;
      },
    });
    const tokens = sessionId === null ? 0 : summarizeSessions([sessionId]).totalTokens;
    return {
      status: result.status,
      error: result.error,
      sessionId,
      tokens,
    };
  };
}
