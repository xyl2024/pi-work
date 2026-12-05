import type { AgentHostCommand } from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import type { AgentHostLink, AgentHostRequestOptions } from "./link";
import { getAgentHostSupervisor } from "./supervisor";

const log = createLogger("agent-host-actions-client");

export class AgentHostUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentHostUnavailableError";
  }
}

export interface AgentHostAskOptions extends AgentHostRequestOptions {
  link?: AgentHostLink;
}

let requestCounter = 0;

function runningLink(options: AgentHostAskOptions): AgentHostLink | null {
  if (options.link) return options.link;
  const supervisor = getAgentHostSupervisor();
  return supervisor.isRunning() ? supervisor.link() : null;
}

export async function askAgentHost(
  command: AgentHostCommand,
  options: AgentHostAskOptions = {},
): Promise<unknown> {
  const link = runningLink(options);
  if (!link) throw new AgentHostUnavailableError("The agent host is not running");
  requestCounter += 1;
  try {
    return await link.request({ type: "command", id: `action:${requestCounter}`, command }, options);
  } catch (error) {
    log.warn("an action asked of the agent host failed", { action: command.kind, error: String(error) });
    throw error;
  }
}
