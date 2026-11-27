import { NextResponse } from "next/server";
import type { SessionEvent } from "@/lib/shared/session-events";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5SessionMapping } from "@/lib/server/open-management/h5-sessions";
import { rpcH5SessionPort, rejectPendingH5Permissions } from "@/lib/server/open-management/h5-service";
import { getRpcSession } from "@/lib/server/rpc-manager";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const instanceId = new URL(req.url).searchParams.get("instance");
  if (!instanceId) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const mapping = readH5SessionMapping(slug, instanceId);
  if (!mapping) return NextResponse.json({ error: "not_found" }, { status: 404 });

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

  const stream = new ReadableStream({
    start(controller) {
      const encode = (data: unknown) => {
        const text = `data: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(new TextEncoder().encode(text));
      };

      const connected: SessionEvent = { type: "connected", sessionId };
      encode(connected);

      const unsubscribe = session.onEvent((event) => {
        encode(event);
      });

      try {
        session.emitTreeUpdate();
      } catch {
      }

      try {
        for (const event of session.snapshotPendingGates()) encode(event);
      } catch {
      }

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(new TextEncoder().encode(":\n\n"));
        } catch {
        }
      }, 30_000);

      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          rejectPendingH5Permissions(session);
        } catch {}
        try { controller.close(); } catch {}
      };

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
