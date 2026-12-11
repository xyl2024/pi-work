import type { AgentHostSessionSource, AgentHostToolCatalogEntry } from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";
import { nextAgentHostRequestId, runningHostLink } from "./host-link";

const log = createLogger("agent-host-catalog");

const CATALOG_TIMEOUT_MS = 60_000;

export async function readAgentHostToolCatalog(input: {
  cwd: string;
  source: AgentHostSessionSource;
}): Promise<AgentHostToolCatalogEntry[]> {
  const link = runningHostLink();
  if (!link) {
    const { listDeclarableTools } = await import("../tool-catalog");
    return listDeclarableTools(input);
  }
  const result = await link
    .request(
      {
        type: "command",
        id: nextAgentHostRequestId("tool_catalog"),
        command: { kind: "tool_catalog", cwd: input.cwd, source: input.source },
      },
      { timeoutMs: CATALOG_TIMEOUT_MS },
    )
    .catch((error: unknown) => {
      log.warn("tool catalog request failed", { cwd: input.cwd, error: String(error) });
      throw error;
    });
  return Array.isArray(result) ? (result as AgentHostToolCatalogEntry[]) : [];
}
