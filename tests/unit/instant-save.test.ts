import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInstantSave } from "@/lib/client/instant-save";

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DEBOUNCE_MS = 400;

function createHarness<V>(
  initial: V,
  options: { manual?: boolean; equals?: (a: V, b: V) => boolean } = {},
) {
  const writes: V[] = [];
  const errors: unknown[] = [];
  const pending: Deferred[] = [];
  const saver = createInstantSave<V>({
    initial,
    write: (value) => {
      writes.push(value);
      if (!options.manual) return Promise.resolve();
      const next = deferred();
      pending.push(next);
      return next.promise;
    },
    report: (error) => {
      errors.push(error);
    },
    debounceMs: DEBOUNCE_MS,
    equals: options.equals,
  });
  return { saver, writes, errors, pending };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("instant save debounce", () => {
  it("merges a burst of edits into one write of the last value", async () => {
    const { saver, writes } = createHarness("");

    saver.set("a");
    saver.set("ab");
    saver.set("abc");
    expect(writes).toEqual([]);

    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual(["abc"]);
    expect(saver.getSnapshot()).toEqual({ value: "abc", confirmed: "abc", status: "idle" });
  });

  it("reports a pending draft before the write starts", () => {
    const { saver } = createHarness("");

    saver.set("draft");

    expect(saver.getSnapshot().status).toBe("pending");
    expect(saver.getSnapshot().value).toBe("draft");
    expect(saver.getSnapshot().confirmed).toBe("");
  });

  it("skips the write when the draft goes back to the confirmed value", async () => {
    const { saver, writes } = createHarness("saved");

    saver.set("other");
    saver.set("saved");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual([]);
    expect(saver.getSnapshot().status).toBe("idle");
  });

  it("keeps the snapshot untouched when an edit equals the draft", async () => {
    const { saver, writes } = createHarness("");

    saver.set("same");
    saver.set("same");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual(["same"]);
  });

  it("compares drafts with the injected equality", async () => {
    const { saver, writes } = createHarness<string[]>([], {
      equals: (a, b) => a.length === b.length && a.every((item, index) => item === b[index]),
    });

    saver.set(["bash"]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    saver.set(["bash"]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual([["bash"]]);
  });
});

describe("instant save serialization", () => {
  it("keeps one write in flight and merges the edits that arrive meanwhile", async () => {
    const { saver, writes, pending } = createHarness("", { manual: true });

    saver.set("first");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writes).toEqual(["first"]);

    saver.set("second");
    saver.set("third");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writes).toEqual(["first"]);
    expect(saver.getSnapshot().status).toBe("pending");
    expect(saver.getSnapshot().confirmed).toBe("");

    pending[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual(["first", "third"]);

    pending[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual(["first", "third"]);
    expect(saver.getSnapshot()).toEqual({ value: "third", confirmed: "third", status: "idle" });
  });

  it("settles the confirmed value after every successful write", async () => {
    const { saver, pending } = createHarness("", { manual: true });

    saver.set("value");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(saver.getSnapshot().confirmed).toBe("");

    pending[0].resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot().confirmed).toBe("value");
    expect(saver.getSnapshot().value).toBe("value");
    expect(saver.getSnapshot().status).toBe("idle");
  });
});

describe("instant save failure", () => {
  it("rolls the draft back to the confirmed value and reports the error", async () => {
    const { saver, errors, pending } = createHarness("saved", { manual: true });

    saver.set("broken");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    const failure = new Error("write failed");
    pending[0].reject(failure);
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toEqual({ value: "saved", confirmed: "saved", status: "error" });
    expect(errors).toEqual([failure]);
  });

  it("writes again after a failure", async () => {
    const { saver, errors, pending } = createHarness("saved", { manual: true });

    saver.set("broken");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    pending[0].reject(new Error("write failed"));
    await vi.advanceTimersByTimeAsync(0);

    saver.set("fixed");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    pending[1].resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toEqual({ value: "fixed", confirmed: "fixed", status: "idle" });
    expect(errors).toHaveLength(1);
  });

  it("drops the queued edits that arrived during a failed write", async () => {
    const { saver, errors, pending } = createHarness("saved", { manual: true });

    saver.set("first");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    saver.set("second");
    pending[0].reject(new Error("write failed"));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(saver.getSnapshot()).toEqual({ value: "saved", confirmed: "saved", status: "error" });
    expect(errors).toHaveLength(1);
    expect(pending).toHaveLength(1);
  });
});

describe("instant save flush and reset", () => {
  it("flush writes the pending draft without waiting for the debounce", async () => {
    const { saver, writes, pending } = createHarness("", { manual: true });

    saver.set("typed");
    const flushed = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual(["typed"]);

    pending[0].resolve();
    await flushed;
    expect(saver.getSnapshot()).toEqual({ value: "typed", confirmed: "typed", status: "idle" });
  });

  it("flush keeps writing until an edit that lands mid-flight settles", async () => {
    const { saver, writes, pending } = createHarness("", { manual: true });

    saver.set("first");
    const flushed = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    saver.set("second");
    pending[0].resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(writes).toEqual(["first", "second"]);

    pending[1].resolve();
    await flushed;
    expect(saver.getSnapshot()).toEqual({ value: "second", confirmed: "second", status: "idle" });
  });

  it("flush leaves a settled saver alone", async () => {
    const { saver, writes } = createHarness("saved");

    await saver.flush();

    expect(writes).toEqual([]);
    expect(saver.getSnapshot()).toEqual({ value: "saved", confirmed: "saved", status: "idle" });
  });

  it("reset drops the draft and adopts the given value as confirmed", async () => {
    const { saver, writes } = createHarness("old");

    saver.set("draft");
    saver.reset("fresh");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual([]);
    expect(saver.getSnapshot()).toEqual({ value: "fresh", confirmed: "fresh", status: "idle" });
  });
});

describe("instant save subscriptions", () => {
  it("notifies subscribers on every visible change and stops after dispose", async () => {
    const { saver, writes } = createHarness("", { manual: true });
    const seen: string[] = [];
    const unsubscribe = saver.subscribe(() => {
      seen.push(saver.getSnapshot().status);
    });

    saver.set("typed");
    expect(seen).toEqual(["pending"]);
    unsubscribe();

    saver.set("typed again");
    expect(seen).toEqual(["pending"]);

    saver.dispose();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writes).toEqual([]);
  });

  it("ignores edits made after dispose", async () => {
    const { saver, writes } = createHarness("saved");

    saver.dispose();
    saver.set("ignored");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(writes).toEqual([]);
    expect(saver.getSnapshot()).toEqual({ value: "saved", confirmed: "saved", status: "idle" });
  });
});
