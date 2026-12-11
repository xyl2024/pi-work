import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { listProviderCalls } from "@/lib/server/llm-audit-db";

const log = createLogger("api/llm-audit-calls");

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = parseInt(raw ?? "", 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  try {
    const url = new URL(req.url);
    const limit = clampInt(url.searchParams.get("limit"), 50, 1, 200);
    const offset = clampInt(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
    const sessionId = url.searchParams.get("sessionId");
    const statusParam = url.searchParams.get("status");
    const status = statusParam === "ok" || statusParam === "error" ? statusParam : null;
    const modelId = url.searchParams.get("modelId");
    const sourceParam = url.searchParams.get("source");
    const source =
      sourceParam === "user" ||
      sourceParam === "scheduled" ||
      sourceParam === "subagent" ||
      sourceParam === "h5" ||
      sourceParam === "direct" ||
      sourceParam === "btw" ||
      sourceParam === "unknown"
        ? sourceParam
        : null;
    const fromRaw = url.searchParams.get("from");
    const toRaw = url.searchParams.get("to");
    const from = fromRaw && Number.isFinite(Number(fromRaw)) ? Number(fromRaw) : null;
    const to = toRaw && Number.isFinite(Number(toRaw)) ? Number(toRaw) : null;

    const result = listProviderCalls({ limit, offset, sessionId, status, modelId, source, from, to });
    log.info("llm-audit calls", {
      sessionId,
      status,
      modelId,
      source,
      limit,
      offset,
      returned: result.rows.length,
      total: result.total,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(result);
  } catch (error) {
    log.error("llm-audit calls failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
