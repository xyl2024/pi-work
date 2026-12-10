import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { readDingTalkLogin, startDingTalkLogin } from "@/lib/server/dingtalk/login";

export const dynamic = "force-dynamic";

const log = createLogger("api/dingtalk/login");

export function POST() {
  const startedAt = Date.now();
  const frame = startDingTalkLogin();
  log.info("dingtalk device login started", {
    sessionId: frame.sessionId,
    pending: frame.pending,
    durationMs: elapsedMs(startedAt),
  });
  return NextResponse.json(frame);
}

export function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = readCount(url.searchParams.get("sessionId"));
  if (sessionId === null) {
    return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  }
  const frame = readDingTalkLogin(sessionId, readCount(url.searchParams.get("cursor")) ?? 0);
  if (frame === null) {
    return NextResponse.json({ error: "expired" }, { status: 410 });
  }
  return NextResponse.json(frame);
}

function readCount(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  return Number(value);
}
