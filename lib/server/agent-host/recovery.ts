import type { SessionRuntime } from "../../shared/session-runtime";
import { getRegistry } from "../session-registry";
import { notifyStatus } from "../status-stream/events";

export function adoptHostedRuntime(sessionId: string, runtime: SessionRuntime): void {
  const registry = getRegistry();
  registry.set(sessionId, runtime);
  notifyStatus("session");
  runtime.onDestroy(() => {
    if (registry.get(sessionId) !== runtime) return;
    registry.delete(sessionId);
    notifyStatus("session");
  });
}
