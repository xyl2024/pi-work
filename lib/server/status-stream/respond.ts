import type { StatusTopic } from "@/lib/shared/status-stream";
import { statusBroadcaster } from "./broadcaster";
import { encodeStatusFrame, encodeStatusHeartbeat, STATUS_HEARTBEAT_MS } from "./frames";

export function statusEventResponse(req: Request, topics: readonly StatusTopic[]): Response {
  const broadcaster = statusBroadcaster();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const unsubscribe = broadcaster.subscribe(topics, (frame) => {
        if (closed) return;
        try {
          controller.enqueue(encodeStatusFrame(frame));
        } catch {
        }
      });

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encodeStatusHeartbeat());
        } catch {
        }
      }, STATUS_HEARTBEAT_MS);

      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
        }
      };

      req.signal?.addEventListener("abort", () => {
        closed = true;
        cleanup();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
