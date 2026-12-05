declare global {
  var __piSessionIdleDestroyOwner: "wrapper" | "host" | undefined;
}

export const SESSION_IDLE_DESTROY_MS = 10 * 60 * 1000;

export function delegateSessionIdleToHost(): void {
  globalThis.__piSessionIdleDestroyOwner = "host";
}

export function sessionIdleDestroyMs(): number | null {
  return globalThis.__piSessionIdleDestroyOwner === "host" ? null : SESSION_IDLE_DESTROY_MS;
}
