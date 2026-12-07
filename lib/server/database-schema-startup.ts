import { claimSchemaOwnership } from "./schema-ownership";
import { migrateAuditDatabases } from "./audit-databases";
import { openSubagentDb } from "./subagent-store";
import { getSchedulerDb } from "./scheduler/db";
import { db as channelsDb } from "./channels/db";
import { getMemoryDreamDb, markInterruptedDreamRuns } from "./memory-dream-store";

export function bootstrap(): void {
  claimSchemaOwnership();
  migrateAuditDatabases();
  openSubagentDb({ migrate: true });
  getSchedulerDb();
  channelsDb();
  getMemoryDreamDb();
  markInterruptedDreamRuns(Date.now());
}
