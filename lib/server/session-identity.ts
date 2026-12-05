import { getRunSessionSandboxPolicy } from "./scheduler/store";
import {
  getSubagentTaskByChildSessionId,
  hasSubagentStore,
  type SubagentTask,
} from "./subagent-store";
import type { SandboxPolicy } from "../shared/sandbox-policy";

export interface BackgroundSessionIdentity {
  subagentTask: SubagentTask | null;
  scheduledSandboxPolicy: SandboxPolicy | null;
}

export function resolveBackgroundSessionIdentity(sessionId: string): BackgroundSessionIdentity {
  return {
    subagentTask: hasSubagentStore() ? getSubagentTaskByChildSessionId(sessionId) : null,
    scheduledSandboxPolicy: getRunSessionSandboxPolicy(sessionId),
  };
}
