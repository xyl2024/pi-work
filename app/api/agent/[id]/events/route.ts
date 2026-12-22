import { getRpcSession } from "@/lib/server/session-registry";
import { openSessionForRuntime } from "@/lib/server/session-runtime-open";
import { SESSION_RUNTIME_LOST_MESSAGE, type SessionEvent } from "@/lib/shared/session-events";
import { createLogger, elapsedMs } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

const log = createLogger("api/agent/[id]/events");

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const startedAt = Date.now();
  const assistant = new URL(req.url).searchParams.get("assistant") === "1";
  log.info("agent event stream requested", { id });

  let session = getRpcSession(id);
  if (!session || !session.isAlive()) {
    try {
      session = (await openSessionForRuntime(id, { assistant })) ?? undefined;
      if (!session) {
        log.warn("agent event stream session not found", { id, durationMs: elapsedMs(startedAt) });
        return new Response("Session not found", { status: 404 });
      }
      log.info("agent event stream started session", { id, durationMs: elapsedMs(startedAt) });
    } catch (error) {
      log.error("agent event stream failed to start session", { id, error, durationMs: elapsedMs(startedAt) });
      return new Response(`Failed to start agent: ${error}`, { status: 500 });
    }
  }

  const stream = new ReadableStream({
    start(controller) {
      const encode = (data: unknown) => {
        const text = `data: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(new TextEncoder().encode(text));
      };

      const connected: SessionEvent = { type: "connected", sessionId: id };
      encode(connected);

      let closed = false;

      const unsubscribe = session.onEvent((event) => {
        encode(event);
      });

      const stopOnDestroy = session.onDestroy(() => {
        if (closed) return;
        closed = true;
        try {
          encode({ type: "prompt_failed", error: SESSION_RUNTIME_LOST_MESSAGE });
        } catch {}
        cleanup();
      });

      try {
        session.emitTreeUpdate();
      } catch {}

      try {
        for (const event of session.snapshotLiveSystemPromptBatches?.() ?? []) encode(event);
        const pendingModelRetry = session.snapshotPendingModelRetry?.();
        if (pendingModelRetry) encode(pendingModelRetry);
      } catch {}

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(new TextEncoder().encode(":\n\n"));
        } catch {}
      }, 30_000);

      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        stopOnDestroy();
        try {
          controller.close();
        } catch {}
        log.info("agent event stream closed", { id, durationMs: elapsedMs(startedAt) });
      };

      req.signal?.addEventListener("abort", () => {
        closed = true;
        cleanup();
      });
    },
  });

  log.info("agent event stream connected", { id, durationMs: elapsedMs(startedAt) });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
