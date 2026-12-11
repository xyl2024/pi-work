"use client";

export const LOGIN_POLL_MS = 2000;

export interface LoginPollWriter<S> {
  get(): S;
  patch(partial: Partial<S>): void;
}

export interface LoginPollOptions<S> {
  active(state: S): boolean;
  tick(writer: LoginPollWriter<S>, isCurrent: () => boolean): Promise<void>;
}

export interface LoginPoll<S> {
  start(writer: LoginPollWriter<S>): void;
  schedule(): void;
  invalidate(): number;
  epoch(): number;
  stop(): void;
  running(): boolean;
}

export function createLoginPoll<S>(options: LoginPollOptions<S>): LoginPoll<S> {
  let writer: LoginPollWriter<S> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let epoch = 0;

  function clear(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  async function run(target: LoginPollWriter<S>): Promise<void> {
    const started = epoch;
    const isCurrent = () => started === epoch && writer === target;
    if (!options.active(target.get())) return;
    try {
      await options.tick(target, isCurrent);
    } catch {}
    if (!isCurrent()) return;
    schedule();
  }

  function schedule(): void {
    if (timer !== null) return;
    const target = writer;
    if (target === null) return;
    if (!options.active(target.get())) return;
    timer = setTimeout(() => {
      timer = null;
      void run(target);
    }, LOGIN_POLL_MS);
  }

  return {
    start(target) {
      writer = target;
      schedule();
    },
    schedule,
    invalidate() {
      clear();
      epoch += 1;
      return epoch;
    },
    epoch() {
      return epoch;
    },
    stop() {
      clear();
      epoch += 1;
      writer = null;
    },
    running() {
      return timer !== null;
    },
  };
}
