import type {
  AgentHostBackgroundJobDetail,
  AgentHostQueryAction,
  AgentHostStopAllSubagentsDetail,
  AgentHostSubagentTasksDetail,
} from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import type { AgentHostLink } from "./link";
import { getAgentHostSupervisor } from "./supervisor";

const log = createLogger("agent-host-query");

export interface AgentHostQueryResultByAction {
  background_jobs: AgentHostBackgroundJobDetail[];
  subagent_tasks: AgentHostSubagentTasksDetail;
  stop_all_subagent_tasks: AgentHostStopAllSubagentsDetail;
}

export interface AgentHostQueryOptions {
  link?: AgentHostLink;
  timeoutMs?: number;
}

const DEFAULT_QUERY_TIMEOUT_MS = 10_000;

let requestCounter = 0;

export async function readSessionDetail<A extends AgentHostQueryAction>(
  sessionId: string,
  action: A,
  options: AgentHostQueryOptions = {},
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

function runningHostLink(): AgentHostLink | null {
  const supervisor = getAgentHostSupervisor();
  return supervisor.isRunning() ? supervisor.link() : null;
}

export async function queryAgentHost<A extends AgentHostQueryAction>(
  sessionId: string,
  action: A,
  options: AgentHostQueryOptions = {},
): Promise<AgentHostQueryResultByAction[A]> {
  const link = options.link ?? getAgentHostSupervisor().link();
  const timeoutMs = options.timeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
  const id = `query:${++requestCounter}`;

  const result = await new Promise<unknown>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopFrames();
      stopClose();
      fn();
    };
    const timer = setTimeout(() => {
      settle(() => reject(new Error(`Agent host did not answer ${action} in ${timeoutMs}ms`)));
    }, timeoutMs);
    const stopFrames = link.onFrame((frame) => {
      if (frame.type !== "response" || frame.id !== id) return;
      settle(() => {
        if (frame.ok) resolve(frame.result ?? null);
        else reject(new Error(frame.error?.message ?? `agent host ${action} failed`));
      });
    });
    const stopClose = link.onClose(() => {
      settle(() => reject(new Error(`Agent host link closed before answering ${action}`)));
    });
    link.send({ type: "command", id, command: { kind: "query", sessionId, action } });
  }).catch((error: unknown) => {
    log.warn("session detail query failed", { sessionId, action, error: String(error) });
    throw error;
  });

  return result as AgentHostQueryResultByAction[A];
}
