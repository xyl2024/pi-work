const SWEEP_INTERVAL_MS = 60_000;

let timer: ReturnType<typeof setInterval> | null = null;

function sweep(): void {
  void import("./h5-service")
    .then(({ releaseIdleH5Sessions }) => releaseIdleH5Sessions(Date.now()))
    .catch(() => {});
}

export function bootstrap(): void {
  if (timer !== null) return;
  timer = setInterval(sweep, SWEEP_INTERVAL_MS);
  timer.unref?.();
}
