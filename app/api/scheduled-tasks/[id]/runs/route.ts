import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { schedulerCapability as capability } from "@/lib/server/scheduler/capability";
import { schedulerErrorResponse } from "@/lib/server/scheduler/http";

const log = createLogger("api/scheduled-tasks/runs");

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  try {
    const { id } = await params;

    const url = new URL(req.url);
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam ? parseInt(limitParam, 10) : 50;
    const runs = capability.listRuns(id, Number.isFinite(limit) ? limit : 50);

    log.info("runs listed", { id, count: runs.length, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ runs });
  } catch (error) {
    log.error("runs list failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}
