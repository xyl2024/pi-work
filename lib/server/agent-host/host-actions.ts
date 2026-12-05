import type {
  AgentHostRenameResult,
  AgentHostSubagentManualInputResult,
} from "../../shared/agent-host-protocol";
import type { SessionRuntime } from "../../shared/session-runtime";
import { createLogger } from "../logger";
import {
  submitSubagentManualPrompt,
  SubagentManualInputError,
  type SubagentManualTaskResult,
} from "../subagent-manual-input";

const log = createLogger("agent-host-actions");

export interface AgentHostManualInput {
  childSessionId: string;
  message: string;
  requestId?: string | null;
  hasImages?: boolean;
}

export interface AgentHostActionContext {
  runtime(sessionId: string): SessionRuntime | undefined;
  submitManualInput?(input: AgentHostManualInput): SubagentManualTaskResult;
}

export async function renameSessionInHost(
  sessionId: string,
  name: string,
  context: AgentHostActionContext,
): Promise<AgentHostRenameResult> {
  const runtime = context.runtime(sessionId);
  if (!runtime || !runtime.isAlive()) return { synced: false };
  await runtime.rename(name);
  return { synced: true };
}

export function submitManualInputInHost(
  input: AgentHostManualInput,
  context: AgentHostActionContext,
): AgentHostSubagentManualInputResult {
  const submit = context.submitManualInput ?? submitSubagentManualPrompt;
  try {
    const submitted = submit(input);
    return {
      ok: true,
      taskId: submitted.taskId,
      childSessionId: submitted.childSessionId,
      status: submitted.status,
      subagentName: submitted.subagentName,
      description: submitted.description,
      origin: submitted.origin,
      parentSessionId: submitted.parentSessionId,
      deduped: submitted.deduped,
    };
  } catch (error) {
    if (error instanceof SubagentManualInputError) {
      return { ok: false, code: error.code, message: error.message };
    }
    log.warn("manual subagent input failed in the agent host", {
      sessionId: input.childSessionId,
      error: String(error),
    });
    return {
      ok: false,
      code: "unavailable",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runAgentHostAction(
  command: { action: string; sessionId: string } & Record<string, unknown>,
  context: AgentHostActionContext,
): Promise<unknown> {
  switch (command.action) {
    case "rename_session":
      return await renameSessionInHost(command.sessionId, String(command.name ?? ""), context);
    case "subagent_manual_input":
      return submitManualInputInHost(
        {
          childSessionId: command.sessionId,
          message: String(command.message ?? ""),
          requestId: typeof command.requestId === "string" ? command.requestId : null,
          hasImages: command.hasImages === true,
        },
        context,
      );
    default:
      throw new Error(`The agent host does not run ${command.action}`);
  }
}
