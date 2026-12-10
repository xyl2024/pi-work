import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { readDingTalkProfiles } from "@/lib/server/dingtalk/profiles";
import { errorMessage } from "@/lib/shared/error-message";
import type { DingTalkProfileOverview } from "@/lib/shared/dingtalk-auth";

export const dynamic = "force-dynamic";

const log = createLogger("api/dingtalk/profiles");

function overview(overrides: Partial<DingTalkProfileOverview>): DingTalkProfileOverview {
  return { profiles: [], currentId: null, error: null, ...overrides };
}

export async function GET() {
  const startedAt = Date.now();
  try {
    const result = await readDingTalkProfiles();
    if (!result.ok) {
      log.info("dingtalk profiles unreadable", {
        durationMs: elapsedMs(startedAt),
      });
      return NextResponse.json(overview({ error: result.detail }));
    }
    log.info("dingtalk profiles read", {
      count: result.list.profiles.length,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(overview(result.list));
  } catch (error) {
    log.error("dingtalk profiles failed", {
      error: errorMessage(error),
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(overview({ error: errorMessage(error) }));
  }
}
