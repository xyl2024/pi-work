import type { AgentHostCommand, AgentHostGlobalSignal } from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import type { AgentHostLink } from "./link";
import { nextAgentHostRequestId, runningHostLink, type AgentHostCallOptions } from "./host-link";

const log = createLogger("agent-host-actions-client");

export class AgentHostUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentHostUnavailableError";
  }
}

let motherLink: AgentHostLink | null = null;

export function bindMotherLink(link: AgentHostLink | null): () => void {
  motherLink = link;
  return () => {
    if (motherLink === link) motherLink = null;
  };
}

export function isInsideAgentHost(): boolean {
  return motherLink !== null;
}

export function reportGlobalSignalToMother(signal: AgentHostGlobalSignal): void {
  motherLink?.send({ type: "global_status", signal, at: Date.now() });
}

export async function askMother(
  command: AgentHostCommand,
  options: AgentHostCallOptions = {},
): Promise<unknown> {
  const link = motherLink;
  if (!link) throw new AgentHostUnavailableError("This process is not the agent host");
  return await link.request({ type: "command", id: nextAgentHostRequestId("mother"), command }, options);
}

export async function askAgentHost(
  command: AgentHostCommand,
  options: AgentHostCallOptions = {},
): Promise<unknown> {
  const link = options.link ?? runningHostLink();
  if (!link) throw new AgentHostUnavailableError("The agent host is not running");
  try {
    return await link.request({ type: "command", id: nextAgentHostRequestId("action"), command }, options);
  } catch (error) {
    log.warn("an action asked of the agent host failed", { action: command.kind, error: String(error) });
    throw error;
  }
}
