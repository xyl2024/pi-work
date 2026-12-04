import { openLlmAuditDb } from "./llm-audit-db";
import { openTokenAuditDb } from "./token-audit-db";

export function migrateAuditDatabases(): void {
  openTokenAuditDb({ migrate: true });
  openLlmAuditDb({ migrate: true });
}
