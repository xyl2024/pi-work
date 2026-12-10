import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { readDingTalkAuthStatus } from "@/lib/server/dingtalk/status";
import { errorMessage } from "@/lib/shared/error-message";
import { unreadableDingTalkStatus } from "@/lib/shared/dingtalk-auth";

export const dynamic = "force-dynamic";

const log = createLogger("api/dingtalk/status");

export async function GET() {
  const startedAt = Date.now();
  try {
    const status = await readDingTalkAuthStatus();
    log.info("dingtalk auth status", {
      phase: status.phase,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(status);
  } catch (error) {
    log.error("dingtalk auth status failed", {
      error: errorMessage(error),
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(unreadableDingTalkStatus(errorMessage(error)));
  }
}
