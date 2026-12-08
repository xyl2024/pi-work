import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { memoryDisabled } from "@/lib/server/memory-api";
import { getMemoryDreamManager } from "@/lib/server/memory-dream-runtime";
import { nextMemoryDreamStart } from "@/lib/server/memory-dream-schedule-runtime";
import type { MemoryDreamsResponse } from "@/lib/shared/memory-dream";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/dreams");

export async function GET() {
  const startedAt = Date.now();
  const disabled = memoryDisabled();
  if (disabled !== null) return disabled;
  try {
    const manager = getMemoryDreamManager();
    const status = manager.status();
    const body: MemoryDreamsResponse = {
      running: status.running,
      last: status.last,
      next: nextMemoryDreamStart()?.toISOString() ?? null,
      runs: manager.list(20),
    };
    log.info("memory dreams listed", { runs: body.runs.length, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(body);
  } catch (error) {
    log.error("memory dreams list failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
