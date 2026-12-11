import { NextResponse } from "next/server";
import { readAgentDefaultModel, writeAgentDefaultModel } from "@/lib/server/agent-settings";
import { createLogger, elapsedMs } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

const log = createLogger("api/agent-settings/default-model");

export async function GET() {
  const startedAt = Date.now();
  try {
    const defaultModel = await readAgentDefaultModel();
    log.info("default model read", { durationMs: elapsedMs(startedAt), set: defaultModel !== null });
    return NextResponse.json({ defaultModel });
  } catch (error) {
    log.error("default model read failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as { provider?: unknown; modelId?: unknown };
    const provider = typeof body.provider === "string" ? body.provider.trim() : "";
    const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
    if (!provider || !modelId) {
      return NextResponse.json({ error: "provider and modelId are required" }, { status: 400 });
    }
    await writeAgentDefaultModel({ provider, modelId });
    log.info("default model written", { provider, modelId, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error("default model write failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
