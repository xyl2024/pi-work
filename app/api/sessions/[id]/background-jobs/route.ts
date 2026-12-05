import { NextResponse } from "next/server";
import { readBackgroundJobViewsForSession } from "@/lib/server/background-jobs-view";
import { createLogger } from "@/lib/server/logger";

const log = createLogger("api/sessions/[id]/background-jobs");

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  try {
    return NextResponse.json(
      { jobs: await readBackgroundJobViewsForSession(id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("list background jobs failed", { id, error });
    return NextResponse.json({ error: "Failed to load background jobs" }, { status: 500 });
  }
}
