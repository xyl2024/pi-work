import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { memoryDisabled } from "@/lib/server/memory-api";
import { getMemoryDreamManager } from "@/lib/server/memory-dream-runtime";
import { parseMemoryDreamRecord, type MemoryDreamRunResponse } from "@/lib/shared/memory-dream";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/dreams/run-detail");

export async function GET(_req: Request, context: { params: Promise<{ runId: string }> }) {
  const startedAt = Date.now();
  const disabled = memoryDisabled();
  if (disabled !== null) return disabled;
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
