import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { signOutDingTalkAccount } from "@/lib/server/dingtalk/profiles";
import { errorMessage } from "@/lib/shared/error-message";

export const dynamic = "force-dynamic";

const log = createLogger("api/dingtalk/logout");

export async function POST() {
  const startedAt = Date.now();
  try {
    const outcome = await signOutDingTalkAccount();
    if (!outcome.ok) {
      log.info("dingtalk logout failed", { durationMs: elapsedMs(startedAt) });
      return NextResponse.json({ error: "dws_failed", detail: outcome.detail }, { status: 502 });
    }
    log.info("dingtalk logged out", { durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("dingtalk logout failed", {
      error: errorMessage(error),
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ error: "dws_failed", detail: errorMessage(error) }, { status: 502 });
  }
}
