import type { SessionRuntime } from "../../shared/session-runtime";
import { getRegistry } from "../session-registry";

export function adoptHostedRuntime(sessionId: string, runtime: SessionRuntime): void {
  const registry = getRegistry();
  registry.set(sessionId, runtime);
  runtime.onDestroy(() => {
    if (registry.get(sessionId) === runtime) registry.delete(sessionId);
  });
}
