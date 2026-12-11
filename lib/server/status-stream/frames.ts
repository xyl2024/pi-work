import type { StatusFrame } from "@/lib/shared/status-stream";

export const STATUS_HEARTBEAT_MS = 25_000;

const encoder = new TextEncoder();

export function encodeStatusFrame(frame: StatusFrame): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(frame)}\n\n`);
}

export function encodeStatusHeartbeat(): Uint8Array {
  return encoder.encode(":\n\n");
}
