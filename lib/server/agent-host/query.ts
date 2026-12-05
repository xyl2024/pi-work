import type {
  AgentHostBackgroundJobDetail,
  AgentHostQueryAction,
  AgentHostSessionContextUsageDetail,
  AgentHostStopAllSubagentsDetail,
  AgentHostSubagentTasksDetail,
} from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import { resolveAgentRuntimeMode, type AgentRuntimeMode } from "./mode";
import { nextAgentHostRequestId, runningHostLink, type AgentHostCallOptions } from "./host-link";
import { getAgentHostSupervisor } from "./supervisor";

const log = createLogger("agent-host-query");

export interface AgentHostQueryResultByAction {
  background_jobs: AgentHostBackgroundJobDetail[];
  subagent_tasks: AgentHostSubagentTasksDetail;
  stop_all_subagent_tasks: AgentHostStopAllSubagentsDetail;
  session_context_usage: AgentHostSessionContextUsageDetail;
}

const DEFAULT_QUERY_TIMEOUT_MS = 10_000;

export interface HostDetailQuery<Detail> {
  mode?: AgentRuntimeMode;
  query?: (sessionId: string) => Promise<Detail | null>;
}

export async function readHostDetailOrLocal<A extends AgentHostQueryAction, Value>(
  sessionId: string,
  action: A,
  query: HostDetailQuery<AgentHostQueryResultByAction[A]>,
  local: () => Value,
  fromDetail: (detail: AgentHostQueryResultByAction[A]) => Value,
): Promise<Value> {
  const mode = query.mode ?? resolveAgentRuntimeMode();
  if (mode === "in-process") return local();
  const ask = query.query ?? ((id: string) => tryReadHostSessionDetail(id, action));
  const detail = await ask(sessionId);
  return detail === null ? local() : fromDetail(detail);
}

export async function tryReadHostSessionDetail<A extends AgentHostQueryAction>(
  sessionId: string,
  action: A,
  options: AgentHostCallOptions = {},
): Promise<AgentHostQueryResultByAction[A] | null> {
  const link = options.link ?? runningHostLink();
  if (!link) return null;
  try {
    return await queryAgentHost(sessionId, action, { ...options, link });
  } catch (error) {
    log.warn("falling back to this process for session detail", { sessionId, action, error: String(error) });
    return null;
  }
}

export async function queryAgentHost<A extends AgentHostQueryAction>(
  sessionId: string,
  action: A,
  options: AgentHostCallOptions = {},
): Promise<AgentHostQueryResultByAction[A]> {
  const link = options.link ?? getAgentHostSupervisor().link();
  const timeoutMs = options.timeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
  try {
    const result = await link.request(
      {
        type: "command",
        id: nextAgentHostRequestId("query"),
        command: { kind: "query", sessionId, action },
      },
      { timeoutMs },
    );
    return result as AgentHostQueryResultByAction[A];
  } catch (error) {
    log.warn("session detail query failed", { sessionId, action, error: String(error) });
    throw error;
  }
}
