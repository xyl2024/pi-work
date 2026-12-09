export type InstantSaveStatus = "idle" | "pending" | "saving" | "error";

export interface InstantSaveSnapshot<V> {
  readonly value: V;
  readonly confirmed: V;
  readonly status: InstantSaveStatus;
}

export interface InstantSaveOptions<V> {
  initial: V;
  write: (value: V) => Promise<void>;
  report: (error: unknown) => void;
  debounceMs?: number;
  equals?: (a: V, b: V) => boolean;
}

export interface InstantSave<V> {
  getSnapshot(): InstantSaveSnapshot<V>;
  subscribe(listener: () => void): () => void;
  set(value: V): void;
  flush(): Promise<void>;
  reset(value: V): void;
  dispose(): void;
}

const DEFAULT_DEBOUNCE_MS = 400;

export function createInstantSave<V>(options: InstantSaveOptions<V>): InstantSave<V> {
  const equals = options.equals ?? Object.is;
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const listeners = new Set<() => void>();
  let snapshot: InstantSaveSnapshot<V> = {
    value: options.initial,
    confirmed: options.initial,
    status: "idle",
  };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let draining: Promise<void> | null = null;
  let disposed = false;

  function emit(): void {
    for (const listener of [...listeners]) listener();
  }

  function clearTimer(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  function schedule(): void {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void start();
    }, debounceMs);
  }

  async function drain(): Promise<void> {
    clearTimer();
    while (!disposed && !equals(snapshot.value, snapshot.confirmed)) {
      const target = snapshot.value;
      snapshot = { ...snapshot, status: "saving" };
      emit();
      try {
        await options.write(target);
      } catch (error) {
        snapshot = { value: snapshot.confirmed, confirmed: snapshot.confirmed, status: "error" };
        emit();
        options.report(error);
        return;
      }
      snapshot = { ...snapshot, confirmed: target };
      snapshot = { ...snapshot, status: equals(snapshot.value, target) ? "idle" : "pending" };
      emit();
    }
  }

  function start(): Promise<void> {
    if (draining) return draining;
    const run = drain().finally(() => {
      draining = null;
    });
    draining = run;
    return run;
  }

  function set(value: V): void {
    if (disposed) return;
    if (draining === null && equals(value, snapshot.confirmed)) {
      clearTimer();
      snapshot = { value, confirmed: snapshot.confirmed, status: "idle" };
      emit();
      return;
    }
    snapshot = { value, confirmed: snapshot.confirmed, status: "pending" };
    emit();
    schedule();
  }

  async function flush(): Promise<void> {
    clearTimer();
    while (!disposed && !equals(snapshot.value, snapshot.confirmed)) {
      await start();
    }
  }

  function reset(value: V): void {
    clearTimer();
    snapshot = { value, confirmed: value, status: "idle" };
    emit();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    disposed = true;
    clearTimer();
    listeners.clear();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe,
    set,
    flush,
    reset,
    dispose,
  };
}
