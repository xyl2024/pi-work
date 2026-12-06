import { NextResponse } from "next/server";
import { runningSessionsPayload } from "@/lib/shared/running-sessions";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessions = await listAllSessionsHeaderOnly();
  return NextResponse.json(runningSessionsPayload(listRunningRpcSessions(), sessions));
}
