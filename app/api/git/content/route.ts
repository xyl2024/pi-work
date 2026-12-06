import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { readHeadText } from "@/lib/server/git-head-content";

export const dynamic = "force-dynamic";

const log = createLogger("api/git/content");

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cwd = searchParams.get("cwd");
  const file = searchParams.get("file");
  const startedAt = Date.now();

  if (!cwd || !file) {
    log.warn("get head content rejected", { reason: "missing cwd or file", durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: "cwd and file required" }, { status: 400 });
  }

  let content: string | null = null;
  try {
    content = await readHeadText(cwd, file);
  } catch (err) {
    log.warn("get head content failed", { cwd, file, error: String(err) });
    content = null;
  }

  log.info("get head content completed", {
    cwd,
    file,
    chars: content?.length ?? 0,
    durationMs: elapsedMs(startedAt),
  });

  return NextResponse.json({ content });
}
