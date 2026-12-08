import { NextResponse } from "next/server";
import { readConfig } from "@/lib/server/config";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { memoryDisabled } from "@/lib/server/memory-api";
import { getMemoryDreamManager } from "@/lib/server/memory-dream-runtime";
import type { MemoryDreamStartResponse } from "@/lib/shared/memory-dream";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/dreams/run");

export async function POST() {
  const startedAt = Date.now();
  const disabled = memoryDisabled();
  if (disabled !== null) return disabled;
  const memory = readConfig().memory;
  if (memory.rhythm === "off") {
    return NextResponse.json({ error: "Memory dreaming is off" }, { status: 404 });
  }
  try {
    const result = getMemoryDreamManager().start();
    const body: MemoryDreamStartResponse = {
      started: result.started,
      runId: result.runId,
      runningSince: result.runningSince,
    };
    log.info("memory dream trigger", { ...body, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(body, { status: result.started ? 202 : 409 });
  } catch (error) {
    log.error("memory dream trigger failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
