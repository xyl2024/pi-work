import { NextResponse } from "next/server";
import { readConfig } from "@/lib/server/config";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { getMemoryDreamManager } from "@/lib/server/memory-dream-runtime";
import { parseMemoryDreamRecord, type MemoryDreamRunResponse } from "@/lib/shared/memory-dream";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/dreams/run-detail");

export async function GET(_req: Request, context: { params: Promise<{ runId: string }> }) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) {
    return NextResponse.json({ error: "Memory is not enabled" }, { status: 404 });
  }
  const { runId } = await context.params;
  const manager = getMemoryDreamManager();
  const run = manager.get(runId);
  if (run === null) {
    return NextResponse.json({ error: "Dream run not found" }, { status: 404 });
  }
  const text = run.status === "running" ? null : manager.readRecord(runId);
  const body: MemoryDreamRunResponse = {
    run,
    record: text === null ? null : parseMemoryDreamRecord(runId, text),
    text,
  };
  log.info("memory dream read", { runId, status: run.status, durationMs: elapsedMs(startedAt) });
  return NextResponse.json(body);
}
