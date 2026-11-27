import { releaseIdleH5Sessions } from "./h5-service";

const SWEEP_INTERVAL_MS = 60_000;

let timer: ReturnType<typeof setInterval> | null = null;

export function bootstrap(): void {
  if (timer !== null) return;
  timer = setInterval(() => {
    try {
      releaseIdleH5Sessions(Date.now());
    } catch {
    }
  }, SWEEP_INTERVAL_MS);
  timer.unref?.();
}
