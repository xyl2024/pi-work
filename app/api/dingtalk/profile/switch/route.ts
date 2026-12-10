import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { switchDingTalkProfile } from "@/lib/server/dingtalk/profiles";
import { errorMessage } from "@/lib/shared/error-message";

export const dynamic = "force-dynamic";

const log = createLogger("api/dingtalk/profile/switch");

export async function POST(request: Request) {
  const startedAt = Date.now();
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (body === null) return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (id === "") return NextResponse.json({ error: "profile_id_required" }, { status: 400 });

  try {
    const outcome = await switchDingTalkProfile(id);
    if (!outcome.ok) {
      log.info("dingtalk profile switch failed", {
        id,
        durationMs: elapsedMs(startedAt),
      });
      return NextResponse.json({ error: "dws_failed", detail: outcome.detail }, { status: 502 });
    }
    log.info("dingtalk profile switched", { id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("dingtalk profile switch failed", {
      id,
      error: errorMessage(error),
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ error: "dws_failed", detail: errorMessage(error) }, { status: 502 });
  }
}
