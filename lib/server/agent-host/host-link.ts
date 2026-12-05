import type { AgentHostLink, AgentHostRequestOptions } from "./link";
import { getAgentHostSupervisor } from "./supervisor";

export interface AgentHostCallOptions extends AgentHostRequestOptions {
  link?: AgentHostLink;
}

let requestCounter = 0;

export function nextAgentHostRequestId(prefix: string): string {
  requestCounter += 1;
  return `${prefix}:${requestCounter}`;
}

export function runningHostLink(): AgentHostLink | null {
  const supervisor = getAgentHostSupervisor();
  return supervisor.isRunning() ? supervisor.link() : null;
}
