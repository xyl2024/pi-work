import { NextResponse } from "next/server";
import { machineOsName, sessionUsageSummary } from "@/lib/server/status-bar";
import { currentInteractiveShellName } from "@/lib/server/interactive-shell";
import type { StatusBarSnapshot } from "@/lib/shared/status-bar-format";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionId = new URL(request.url).searchParams.get("sessionId")?.trim() || null;
  const payload: StatusBarSnapshot = {
    os: machineOsName(),
    shell: currentInteractiveShellName(),
    session: sessionUsageSummary(sessionId),
  };
  return NextResponse.json(payload);
}
