import type { AgentHostStopAllSubagentsDetail } from "@/lib/shared/agent-host-protocol";
import { resolveAgentRuntimeMode, type AgentRuntimeMode } from "./agent-host/mode";
import { readSessionDetail } from "./agent-host/query";
import { stopAllSubagentTasksForParent, type StopAllSubagentResult } from "./subagent-tasks";

export interface StopAllSubagentTasksOptions {
  query?: (sessionId: string) => Promise<AgentHostStopAllSubagentsDetail | null>;
  mode?: AgentRuntimeMode;
}

export async function stopAllSubagentTasks(
  parentSessionId: string,
  options: StopAllSubagentTasksOptions = {},
): Promise<StopAllSubagentResult> {
  const mode = options.mode ?? resolveAgentRuntimeMode();
  if (mode === "in-process") return stopAllSubagentTasksForParent(parentSessionId);
  const query = options.query ?? ((id: string) => readSessionDetail(id, "stop_all_subagent_tasks"));
  const detail = await query(parentSessionId);
  if (detail) return detail;
  return stopAllSubagentTasksForParent(parentSessionId);
}
