import { NextResponse } from "next/server";
import { existsSync } from "fs";
import { startSessionRuntime } from "@/lib/server/session-runtime-open";
import { getFullAccessByDefault } from "@/lib/server/dangerous-patterns";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import {
  DEFAULT_APPROVAL_POLICY,
  isSandboxMode,
  parseSandboxPolicy,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";

const log = createLogger("api/agent/new");

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = await req.json() as { cwd?: string; [key: string]: unknown };
    const { cwd, ...command } = body;
    const commandType = typeof command.type === "string" ? command.type : "unknown";
    log.info("new agent session requested", {
      cwd,
      commandType,
      provider: typeof command.provider === "string" ? command.provider : undefined,
      modelId: typeof command.modelId === "string" ? command.modelId : undefined,
      toolCount: command.toolNames === "all" ? "all" : Array.isArray(command.toolNames) ? command.toolNames.length : undefined,
      thinkingLevel: typeof command.thinkingLevel === "string" ? command.thinkingLevel : undefined,
      sandboxMode: typeof command.sandboxMode === "string" ? command.sandboxMode : undefined,
    });

    if (!cwd || typeof cwd !== "string") {
      log.warn("new agent session rejected", { reason: "missing cwd", durationMs: elapsedMs(startedAt) });
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    if (!existsSync(cwd)) {
      log.warn("new agent session rejected", { cwd, reason: "cwd not found", durationMs: elapsedMs(startedAt) });
      return NextResponse.json({ error: `Directory does not exist: ${cwd}` }, { status: 400 });
    }
    if (body.sandboxMode !== undefined && !isSandboxMode(body.sandboxMode)) {
      log.warn("new agent session rejected", { cwd, reason: "unknown sandbox mode", durationMs: elapsedMs(startedAt) });
      return NextResponse.json({ error: `Unknown sandbox mode: ${String(body.sandboxMode)}` }, { status: 400 });
    }

    const { provider, modelId, toolNames, thinkingLevel, sandboxMode, assistant, ...promptCommand } = command as { provider?: string; modelId?: string; toolNames?: string[] | "all"; thinkingLevel?: string; sandboxMode?: unknown; assistant?: unknown; [key: string]: unknown };

    const sandboxPolicy: SandboxPolicy = isSandboxMode(sandboxMode)
      ? { mode: sandboxMode, approval: DEFAULT_APPROVAL_POLICY }
      : parseSandboxPolicy(getFullAccessByDefault() ? "full_access" : undefined);

    const tempKey = `__new__${Date.now()}`;
    const { runtime: session, realSessionId } = await startSessionRuntime({
      sessionId: tempKey,
      sessionFile: "",
      cwd,
      ...(toolNames !== undefined ? { toolNames } : {}),
      source: "user",
      options: {
        sandboxPolicy,
        ...(assistant === true ? { assistant: true } : {}),
      },
    });

    globalThis.__piAllowedRootsCache?.roots.add(cwd);

    if (provider && modelId) {
      await session.send({ type: "set_model", provider, modelId });
    }

    if (thinkingLevel) {
      await session.send({ type: "set_thinking_level", level: thinkingLevel });
    }

    const result = await session.send(promptCommand);

    log.info("new agent session completed", {
      cwd,
      sessionId: realSessionId,
      commandType,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ success: true, sessionId: realSessionId, data: result });
  } catch (error) {
    log.error("new agent session failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
