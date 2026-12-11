export const GLOBAL_SIGNAL_WINDOW_MS = 75;

export interface SignalCoalescer {
  signal(): void;
  dispose(): void;
}

export function createSignalCoalescer(onSignal: () => void, windowMs: number): SignalCoalescer {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    signal() {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        onSignal();
      }, windowMs);
      timer.unref?.();
    },
    dispose() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
    },
  };
}
