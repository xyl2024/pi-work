import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { schedulerCapability as capability } from "@/lib/server/scheduler/capability";
import { schedulerErrorResponse } from "@/lib/server/scheduler/http";

const log = createLogger("api/scheduled-tasks/run");

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  try {
    const { id } = await params;
    const { runId } = capability.runNow(id);
    log.info("task triggered manually", { id, runId, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ runId });
  } catch (error) {
    log.error("manual run failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}
