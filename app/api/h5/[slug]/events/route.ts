import { NextResponse } from "next/server";
import { SESSION_RUNTIME_LOST_MESSAGE, type SessionEvent } from "@/lib/shared/session-events";
import { H5_SESSION_ENDED_EVENT } from "@/lib/shared/h5-session-frames";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5SessionMapping, touchH5SessionMapping } from "@/lib/server/open-management/h5-sessions";
import { H5_IDLE_RELEASE_MS } from "@/lib/shared/h5-limits";
import {
  onH5SessionEnded,
  releaseH5InstanceBinding,
  rpcH5SessionPort,
  rejectPendingH5Permissions,
} from "@/lib/server/open-management/h5-service";
import { releaseH5Instance, touchH5Instance } from "@/lib/server/open-management/h5-instances";
import { getRpcSession } from "@/lib/server/session-registry";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const instanceId = new URL(req.url).searchParams.get("instance");
  if (!instanceId) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const mapping = readH5SessionMapping(slug, instanceId);
  if (!mapping) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const cached = getRpcSession(mapping.sessionId);
  if (!cached?.isAlive() && Date.now() - mapping.lastActiveAt >= H5_IDLE_RELEASE_MS) {
    return new Response(null, { status: 204 });
  }

  let sessionId: string;
  try {
    const session = await rpcH5SessionPort.ensureSession({
      key: { slug, instanceId },
      cwd: resolved.cwd,
      config: resolved.config,
    });
    sessionId = session.sessionId ?? mapping.sessionId;
  } catch {
    return NextResponse.json({ error: "session_start_failed" }, { status: 500 });
  }
  const session = getRpcSession(sessionId);
  if (!session) return NextResponse.json({ error: "not_found" }, { status: 404 });

  touchH5Instance(slug, instanceId);
  touchH5SessionMapping(slug, instanceId);

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribeDestroy = () => {};

      const encode = (data: unknown) => {
        const text = `data: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(new TextEncoder().encode(text));
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat !== null) clearInterval(heartbeat);
        unsubscribe();
        unsubscribeEnded();
        unsubscribeDestroy();
        releaseH5Instance(slug, instanceId);
        releaseH5InstanceBinding(slug, instanceId);
        try {
          rejectPendingH5Permissions(session);
        } catch {}
        try {
          controller.close();
        } catch {}
      };

      const connected: SessionEvent = { type: "connected", sessionId };
      encode(connected);

      const unsubscribe = session.onEvent((event) => {
        if (closed) return;
        try {
          encode(event);
        } catch {}
      });

      unsubscribeDestroy = session.onDestroy(() => {
        if (closed) return;
        try {
          encode({ type: "prompt_failed", error: SESSION_RUNTIME_LOST_MESSAGE });
        } catch {}
        cleanup();
      });

      const unsubscribeEnded = onH5SessionEnded(sessionId, (reason) => {
        if (closed) return;
        if (reason === "terminated") {
          try {
            encode({ type: H5_SESSION_ENDED_EVENT });
          } catch {}
        }
        cleanup();
      });

      try {
        session.emitTreeUpdate();
      } catch {}

      try {
        for (const event of session.snapshotLiveSystemPromptBatches?.() ?? []) encode(event);
      } catch {}

      try {
        for (const event of session.snapshotPendingGates()) encode(event);
      } catch {}

      heartbeat = setInterval(() => {
        touchH5Instance(slug, instanceId);
        try {
          controller.enqueue(new TextEncoder().encode(":\n\n"));
        } catch {}
      }, 30_000);

      req.signal?.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
