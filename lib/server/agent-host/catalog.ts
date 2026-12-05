import type {
  AgentHostSessionSource,
  AgentHostToolCatalogEntry,
} from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import { getAgentHostSupervisor } from "./supervisor";

const log = createLogger("agent-host-catalog");

const CATALOG_TIMEOUT_MS = 60_000;

let requestCounter = 0;

export async function readAgentHostToolCatalog(input: {
  cwd: string;
  source: AgentHostSessionSource;
}): Promise<AgentHostToolCatalogEntry[]> {
  const link = getAgentHostSupervisor().link();
  const result = await link.request(
    {
      type: "command",
      id: `tool_catalog:${++requestCounter}`,
      command: { kind: "tool_catalog", cwd: input.cwd, source: input.source },
    },
    { timeoutMs: CATALOG_TIMEOUT_MS },
  ).catch((error: unknown) => {
    log.warn("tool catalog request failed", { cwd: input.cwd, error: String(error) });
    throw error;
  });
  return Array.isArray(result) ? (result as AgentHostToolCatalogEntry[]) : [];
}
