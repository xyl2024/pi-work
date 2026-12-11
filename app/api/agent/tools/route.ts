import { NextResponse } from "next/server";
import { existsSync } from "fs";
import { resolveAgentRuntimeMode } from "@/lib/server/agent-host/mode";
import { readAgentHostToolCatalog } from "@/lib/server/agent-host/catalog";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { normalizeProbeSource } from "@/lib/shared/web-tools";

const log = createLogger("api/agent/tools");

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json().catch(() => ({}))) as { cwd?: unknown; source?: unknown };
    const cwd = typeof body.cwd === "string" ? body.cwd : "";
    const source = normalizeProbeSource(body.source);
    if (!cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    if (!existsSync(cwd)) {
      return NextResponse.json({ error: `Directory does not exist: ${cwd}` }, { status: 400 });
    }

    const available =
      resolveAgentRuntimeMode() === "in-process"
        ? (await import("@/lib/server/tool-catalog")).listDeclarableTools({ cwd, source })
        : await readAgentHostToolCatalog({ cwd, source });

    log.info("tool catalog listed", {
      cwd,
      source,
      count: available.length,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ success: true, data: { available } });
  } catch (error) {
    log.error("tool catalog failed", {
      error: String(error),
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
