export const FALLBACK_POLL_INTERVAL_MS = 20_000;

export const FALLBACK_POLL_MIN_GAP_MS = 5_000;

export interface FallbackPollOptions {
  intervalMs?: number;
  minGapMs?: number;
  onChange: () => void;
  now?: () => number;
}

export interface FallbackPoll {
  start(): void;
  stop(): void;
  noteFetch(at?: number): void;
}

export function createFallbackPoll(options: FallbackPollOptions): FallbackPoll {
  const intervalMs = options.intervalMs ?? FALLBACK_POLL_INTERVAL_MS;
  const minGapMs = options.minGapMs ?? FALLBACK_POLL_MIN_GAP_MS;
  const now = options.now ?? Date.now;
  let lastFetchAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setInterval> | null = null;

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => {
        if (now() - lastFetchAt < minGapMs) return;
        options.onChange();
      }, intervalMs);
      timer.unref?.();
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    },
    noteFetch(at) {
      lastFetchAt = at ?? now();
    },
  };
}
