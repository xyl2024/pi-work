import type { AgentHostStopAllSubagentsDetail } from "@/lib/shared/agent-host-protocol";
import type { AgentRuntimeMode } from "./agent-host/mode";
import { readHostDetailOrLocal } from "./agent-host/query";
import { stopAllSubagentTasksForParent, type StopAllSubagentResult } from "./subagent-tasks";

export interface StopAllSubagentTasksOptions {
  query?: (sessionId: string) => Promise<AgentHostStopAllSubagentsDetail | null>;
  mode?: AgentRuntimeMode;
}

export async function stopAllSubagentTasks(
  parentSessionId: string,
  options: StopAllSubagentTasksOptions = {},
): Promise<StopAllSubagentResult> {
  return await readHostDetailOrLocal(
    parentSessionId,
    "stop_all_subagent_tasks",
    options,
    () => stopAllSubagentTasksForParent(parentSessionId),
    (detail) => detail,
  );
}
