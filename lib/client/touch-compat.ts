export const TOUCH_COMPAT_SUPPRESS_MS = 700;

let suppressUntil = 0;

export function markTouchCompatMouseSuppression(at: number = Date.now()): void {
  suppressUntil = at + TOUCH_COMPAT_SUPPRESS_MS;
}

export function isTouchCompatMouseEvent(at: number = Date.now()): boolean {
  return at < suppressUntil;
}
