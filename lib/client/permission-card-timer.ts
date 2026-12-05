import { H5_PERMISSION_CARD_TIMEOUT_MS } from "@/lib/shared/h5-limits";

export interface PermissionCardTimer {
  start(): void;
  clear(): void;
}

export function createPermissionCardTimer(
  onExpire: () => void,
  timeoutMs: number = H5_PERMISSION_CARD_TIMEOUT_MS,
): PermissionCardTimer {
  let handle: ReturnType<typeof setTimeout> | null = null;

  const clear = (): void => {
    if (handle === null) return;
    clearTimeout(handle);
    handle = null;
  };

  return {
    clear,
    start() {
      clear();
      handle = setTimeout(() => {
        handle = null;
        onExpire();
      }, timeoutMs);
    },
  };
}
