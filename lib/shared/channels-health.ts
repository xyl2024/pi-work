import type { ChannelWorkerHealth } from "./channels/types";

export const CHANNEL_WORKER_FRESH_MS = 30_000;

export interface ChannelWorkerHealthView {
  alive: boolean;
  backingOff: boolean;
  consecutiveFailures: number;
  lastPollAt: string | null;
  retryInMs: number | null;
}

export function channelWorkerHealthView(
  health: ChannelWorkerHealth | null,
  now: number,
): ChannelWorkerHealthView {
  if (health === null) {
    return {
      alive: false,
      backingOff: false,
      consecutiveFailures: 0,
      lastPollAt: null,
      retryInMs: null,
    };
  }
  const lastPollMs = health.lastPollAt === null ? 0 : Date.parse(health.lastPollAt);
  const nextRetryMs = health.nextRetryAt === null ? 0 : Date.parse(health.nextRetryAt);
  const backingOff = health.consecutiveFailures > 0 && nextRetryMs > now;
  return {
    alive: health.lastPollAt !== null && now - lastPollMs < CHANNEL_WORKER_FRESH_MS,
    backingOff,
    consecutiveFailures: health.consecutiveFailures,
    lastPollAt: health.lastPollAt,
    retryInMs: backingOff ? nextRetryMs - now : null,
  };
}
