import type { AgentHostSubagentTasksDetail } from "../shared/agent-host-protocol";
import type { SubagentTaskStatus } from "../shared/types";
import { listSubagentTasks } from "./subagent-store";
import { getExistingSubagentTaskManager } from "./subagent-tasks";

export interface SubagentLiveState {
  isStopping: boolean;
  tasks: ReadonlyMap<string, SubagentTaskStatus | null>;
}

export function readLocalSubagentLiveState(parentSessionId: string): SubagentLiveState {
  const manager = getExistingSubagentTaskManager();
  const tasks = new Map<string, SubagentTaskStatus | null>();
  for (const task of listSubagentTasks(parentSessionId)) {
    tasks.set(task.taskId, manager?.liveStatus(parentSessionId, task.taskId) ?? null);
  }
  return { isStopping: manager?.isStopping(parentSessionId) ?? false, tasks };
}

export function subagentTasksDetailOf(live: SubagentLiveState): AgentHostSubagentTasksDetail {
  return {
    isStopping: live.isStopping,
    tasks: [...live.tasks].map(([taskId, status]) => ({ taskId, status })),
  };
}

export function subagentLiveStateOf(detail: AgentHostSubagentTasksDetail): SubagentLiveState {
  const tasks = new Map<string, SubagentTaskStatus | null>();
  for (const task of detail.tasks) {
    tasks.set(task.taskId, task.status ?? null);
  }
  return { isStopping: detail.isStopping, tasks };
}
