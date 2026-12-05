import { openLlmAuditDb } from "../llm-audit-db";
import { openTokenAuditDb } from "../token-audit-db";

export function prepareAgentHostAuditDatabases(): void {
  openTokenAuditDb({ migrate: false });
  openLlmAuditDb({ migrate: false });
}
