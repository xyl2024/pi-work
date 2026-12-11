import { notifyStatus } from "./status-stream/events";
import type { SessionRuntime } from "../shared/session-runtime";

declare global {
  var __piSessions: Map<string, SessionRuntime> | undefined;
}

export function getRegistry(): Map<string, SessionRuntime> {
  if (!globalThis.__piSessions) {
    globalThis.__piSessions = new Map();
    const cleanup = () => globalThis.__piSessions?.forEach((s) => s.destroy());
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }
  return globalThis.__piSessions;
}

export function getRpcSession(sessionId: string): SessionRuntime | undefined {
  return getRegistry().get(sessionId);
}

export function listRunningRpcSessions(): { id: string; running: boolean }[] {
  const out: { id: string; running: boolean }[] = [];
  for (const [id, session] of getRegistry()) {
    out.push({ id, running: session.isRunning() });
  }
  return out;
}

export function registerSessionRuntime(sessionId: string, runtime: SessionRuntime): void {
  getRegistry().set(sessionId, runtime);
  notifyStatus("session");
}

export function unregisterSessionRuntime(sessionId: string): void {
  if (!getRegistry().delete(sessionId)) return;
  notifyStatus("session");
}
